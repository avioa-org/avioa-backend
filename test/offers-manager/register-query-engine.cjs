const ts = require('typescript'), fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText, f);
const load = Module._load;
Module._load = function(name, parent, ...args) {
  if (name.endsWith('offers-query/engine.cjs')) {
    const file = Module._resolveFilename(name,parent);
    return load.call(this,path.join(path.dirname(file),'domain/query-engine.ts'),parent,...args);
  }
  return load.call(this,name,parent,...args);
};
