import { chromium } from 'playwright';
import fs from 'node:fs';
import { cases } from './cases.mjs';
const [round, ...ids] = process.argv.slice(2);
const OUT = `/tmp/cov-evals/out/${round}`; const VID = `/Users/soumya/Movies/coverage-r3/${round}`;
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(VID, { recursive: true });
const AGENT = 'https://agenticorg.hackathon.pinelabs.com/dashboard/agents/75ee73c4-4058-4497-a89d-104032567a79';
const b = await chromium.launch({ channel: 'chrome' });
async function runCase(id) {
  const c = cases[id];
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, storageState: '/tmp/cov-video/portal-state.json',
    recordVideo: { dir: `${VID}/tmp-${id}`, size: { width: 1600, height: 1000 } } });
  const p = await ctx.newPage();
  const turns = [];
  await p.goto(AGENT, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1000);
  await p.getByRole('button', { name: 'Chat with Agent' }).click();
  await p.waitForTimeout(1200);
  const box = p.getByPlaceholder('Type a message...').first();
  for (const input of c.turns) {
    const sent_at = new Date().toISOString();
    const respP = p.waitForResponse(r => r.url().includes('/api/v1/chat/query') && r.request().method() === 'POST', { timeout: 180000 });
    await box.focus(); await p.keyboard.type(input, { delay: 4 }); await p.keyboard.press('Enter');
    let r, body, attempts = [];
    for (let a = 0; a < 3; a++) {
      const rp = a === 0 ? respP : p.waitForResponse(x => x.url().includes('/api/v1/chat/query') && x.request().method() === 'POST', { timeout: 180000 });
      if (a > 0) { await p.waitForTimeout(12000); await box.focus(); await p.keyboard.type(input, { delay: 4 }); await p.keyboard.press('Enter'); }
      try { r = await rp; body = await r.json().catch(async () => ({ raw: (await r.text()).slice(0, 300) })); }
      catch (e) { body = { error: String(e).split('\n')[0] }; }
      const infra = !r || r.status() >= 500 || /No agent was able to answer/.test(body?.answer || '');
      if (!infra) break;
      attempts.push({ at: new Date().toISOString(), http_status: r?.status(), note: (body?.answer || body?.raw || body?.error || '').slice(0, 120) });
    }
    const reqBody = r ? JSON.parse(r.request().postData() || '{}') : {};
    delete reqBody.csrf_token;
    turns.push({ input, sent_at, infra_retries: attempts, received_at: new Date().toISOString(), http_status: r?.status(), request: reqBody, response: body });
    await p.waitForTimeout(2500);
  }
  await p.screenshot({ path: `${OUT}/${id}.png`, fullPage: false });
  const v = p.video(); await ctx.close();
  await v.saveAs(`${VID}/${id}.webm`); fs.rmSync(`${VID}/tmp-${id}`, { recursive: true, force: true });
  fs.writeFileSync(`${OUT}/${id}.json`, JSON.stringify({ case: id, title: c.title, agent_id: '75ee73c4-4058-4497-a89d-104032567a79', turns }, null, 2));
  console.log('done', id, turns.map(t => t.http_status + '/' + (t.response?.confidence ?? '?')).join(' '));
}
const queue = [...ids]; const workers = [];
for (let i = 0; i < Number(process.env.W || 1); i++) workers.push((async () => { while (queue.length) { const id = queue.shift(); try { await runCase(id); } catch (e) { console.log('FAIL', id, String(e).split('\n')[0]); } } })());
await Promise.all(workers); await b.close();
