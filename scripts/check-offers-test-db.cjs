'use strict';
// Safety gate for integration tests only. Never falls back to DATABASE_URL or .env.
const value=process.env.OFFERS_TEST_DATABASE_URL;
try {
 const url=new URL(value);
 if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.pathname!=='/offers_phase5_test')throw Error();
} catch {
 console.error('Set OFFERS_TEST_DATABASE_URL to an explicitly isolated loopback database named offers_phase5_test. Integration tests can clear its five Offers fixture tables.');
 process.exitCode=1;
}
