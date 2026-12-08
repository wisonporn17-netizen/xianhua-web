const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs'),ts=require('typescript')
function harness({user={id:'admin',email:'wisonporn2517@gmail.com'},failure=false}={}) {
 const calls=[]
 const profiles=[{id:'active',is_premium:true,premium_until:'2099-01-01T00:00:00Z'},{id:'expired',is_premium:true,premium_until:'2000-01-01T00:00:00Z'}]
 const db={auth:{admin:{async listUsers(args){calls.push('accounts');return{data:{total:3,users:[{id:'active',email:'active@example.com',created_at:'2026-01-01'},{id:'expired',email:'expired@example.com',created_at:'2026-01-01'},{id:'missing',email:'missing@example.com',created_at:'2026-01-01'}]},error:failure?{}:null}}}},from(table){calls.push(table);return{select(){return{in:async()=>({data:profiles,error:null}),order(){return{limit:async()=>({data:[],error:null})}}}}}}}
 const exports={}
 const mocks={'@/lib/serverAuth':{serverSupabase:()=>db,authenticatedUser:async()=>user},'@/lib/payments':{paymentJson:(body,status=200)=>({body,status})},'@/lib/membership':{hasActiveMembership:p=>!!p?.is_premium&&Date.parse(p.premium_until)>Date.now()}}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/api/admin/users/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,URL,require:n=>{if(n in mocks)return mocks[n];throw Error(n)}})
 return{route:exports,calls}
}
test('admin user directory rejects anonymous and ordinary accounts before reading private data',async()=>{for(const user of [null,{id:'ordinary',email:'user@example.com'}]){const h=harness({user});const r=await h.route.GET({url:'https://site/api/admin/users'});assert.equal(r.status,user?403:401);assert.equal(h.calls.length,0)}})
test('admin directory includes auth accounts without profiles and computes current entitlement from expiry',async()=>{const h=harness();const r=await h.route.GET({url:'https://site/api/admin/users'});assert.equal(r.status,200);assert.equal(r.body.total,3);assert.equal(r.body.users.length,3);assert.equal(r.body.users[0].premiumActive,true);assert.equal(r.body.users[1].premiumActive,false);assert.equal(r.body.users[2].hasProfile,false);assert.equal(r.body.users[2].premiumActive,false);assert.equal(r.body.users[2].email,'missing@example.com');assert.equal(r.body.users[0].user_metadata,undefined)})
test('invalid pagination and database failures never return private user lists',async()=>{const h=harness();assert.equal((await h.route.GET({url:'https://site/api/admin/users?page=-1'})).status,400);assert.equal(h.calls.length,0);const failed=harness({failure:true});const r=await failed.route.GET({url:'https://site/api/admin/users'});assert.equal(r.status,503);assert.equal(r.body.users,undefined)})
