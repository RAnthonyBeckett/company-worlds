import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, person, Client } from './util.ts';
import { hostDesk } from '../src/host.ts';
import { serve } from '../src/http.ts';
import { Art } from '../src/art.ts';

test('only the host can dispatch an attack, with a surviving account in the ledger', async () => {
  const {w}=makeWorld(), p=person(w), s=w.need('ship',p.ship), art=new Art(w.D,'art');
  const desk=hostDesk(w,art,{save_file:'test.db'},p=>p), app=serve(w,art,{host:desk});
  await new Promise<void>(ok=>app.server.listen(0,'127.0.0.1',ok));
  try {
    const cli=new Client('http://127.0.0.1:'+(app.server.address() as any).port);
    const send=(name:string,args:any,key=app.hostKey)=>cli.call('/api/host',{name,args},{'x-host-key':key});
    assert.equal((await cli.call('/api/host')).status,403);
    assert.equal((await send('god',{player:p.id},'wrong')).status,403);
    assert.equal((await send('add_npc',{kind:'raider',point:s.point})).status,200);
    const npc=w.find('ship',x=>x.manual)!;
    const attack={ship:npc.id,order:'attack',target:s.id};
    assert.notEqual((await send('npc_order',attack)).status,200);
    w.tx(()=>{w.need('ship',s.id).docked=null;});
    assert.equal((await send('npc_order',attack)).status,200);
    assert.ok(w.need('ship',s.id).battle);
    assert.equal(desk.state().controls.history.length,2);
  } finally { await app.stop(); w.db.close(); }
});
