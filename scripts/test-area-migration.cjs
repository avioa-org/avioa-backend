// Exercise both a duplicate permission and a conflict without touching application tables.
const { Client } = require('pg');
const { readFileSync } = require('fs');
const assert = require('node:assert/strict');
const url = new URL(require('dotenv').parse(readFileSync('.env.development')).DATABASE_URL);
assert.equal(url.host, 'localhost:5432');
assert.equal(url.pathname, '/postgres');
const sql = readFileSync('prisma/migrations/20261223153000_master_areas/migration.sql','utf8')
 .replace(/^BEGIN;/,'').replace(/COMMIT;\s*$/,'');
assert(!/^COMMIT;/mi.test(sql));
const client=new Client({connectionString:url.href});
async function run(){
 await client.connect();
 for(const conflict of [false,true]){
 await client.query('BEGIN');
 try{
 await client.query(`
 CREATE SCHEMA isolated_area_fixture;
 SET LOCAL search_path=isolated_area_fixture;
 CREATE TABLE users(user_id text PRIMARY KEY,area text);
 CREATE TABLE password_vault(password_vault_id text PRIMARY KEY);
 CREATE TABLE cesantias_request(area text);
 CREATE TABLE password_permission(password_permission_id text PRIMARY KEY,vault_id text,user_id text,department text,can_view boolean,can_edit boolean,can_delete boolean,can_admin boolean);
 INSERT INTO users VALUES ('one','TECNOLOGÍA'),('two','Tecnología'),('three',null);
 INSERT INTO password_vault VALUES ('both'),('only-one');
 INSERT INTO password_permission VALUES
 ('1','both',null,'TECNOLOGÍA',true,false,false,false),
 ('2','both',null,'Tecnología',true,false,false,false),
 ('3','only-one',null,'TECNOLOGÍA',true,false,false,false),
 ('4','only-one','two',null,true,true,false,false);
 `);
 if(conflict){
 await client.query("UPDATE password_permission SET can_edit=true WHERE password_permission_id='2'");
 await assert.rejects(client.query(sql),/Ambiguous area grants/);
 }else{
 await client.query(sql);
 const {rows}=await client.query('SELECT (SELECT count(*)::int FROM areas) areas,(SELECT count(*)::int FROM password_permission) grants,user_id,vault_id FROM password_permission_exceptions');
 assert.deepEqual(rows,[{areas:1,grants:3,user_id:'two',vault_id:'only-one'}]);
 }
 }finally{await client.query('ROLLBACK')}
 }
 console.log('OK: duplicates consolidated, explicit grant preserved, conflicting grants rejected');
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>client.end());
