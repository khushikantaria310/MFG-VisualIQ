// Run from the repository root. No installation in either project.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT_PATH || '../VisualAi/node_modules/playwright'));
const output = resolve(process.argv[2] || 'dist/kt-inspection');
mkdirSync(output, { recursive: true });
const secret = randomBytes(32).toString('hex');
const backend = spawn('backend/.venv/Scripts/python.exe', ['backend/scripts/asset_preview.py'], {
  windowsHide: true, stdio: ['pipe', 'pipe', 'inherit']
});
const stopped = new Promise(resolve => backend.once('close', resolve));
backend.stdin.write(secret + '\n');
let vite, browser, page;
try {
  const port = await new Promise((accept, reject) => {
    backend.once('exit', () => reject(Error('Preview failed')));
    createInterface({ input: backend.stdout }).on('line', line => {
      if (/^PORT=\d+$/.test(line)) accept(Number(line.slice(5)));
    });
  });
  process.env.VISUALIQ_API_TARGET = 'http://127.0.0.1:' + port;
  vite = await createServer({ envDir: false, server: { host: '127.0.0.1', port: 5173, open: false, watch: null } });
  await vite.listen();
  const url = vite.resolvedUrls.local[0];
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const errors = [];
  const go = path => page.goto(new URL(path, url).href, { waitUntil:'domcontentloaded', timeout:90000 });
  const main = () => page.locator('main');
  const button = name => page.getByRole('button', { name, exact: true });
  const field = name => main().getByLabel(name, { exact: typeof name === 'string' });
  const combo = name => main().getByRole('combobox',{name, exact:true});
  const see = text => main().getByText(text).first().waitFor();
  const api = path => url+'api/v1/'+path;
  const read = async path => {
    const res = await page.request.get(api(path));
    assert.equal(res.status(),200,path);
    return res.json();
  };
  const click = async (label,path) => {
    const [res] = await Promise.all([
      page.waitForResponse(r => r.request().method() !== 'GET' && r.url().endsWith('/'+path)),
      button(label).click(),
    ]);
    assert(res.ok(),label+' '+res.status()+' '+(await res.text()).slice(0,220));
    return res.json();
  };
  const shot = async name => {
    await page.getByText('Loading model…',{exact:true}).first().waitFor({state:'hidden'});
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:resolve(output,name+'.png'),fullPage:true,animations:'disabled'});
  };
  async function widths(name) {
    for(const width of [320,375,390,768,1024,1440]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const overflow = await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      if(overflow>0) console.log(await page.evaluate(()=>Array.from(document.querySelectorAll('*')).filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(-6).map(el=>el.outerHTML.slice(0,120))));
      assert(overflow<=0,name+' at '+width+'px overflows by '+overflow);
      if(width===375 || width===1440) await shot(name+'-'+width);
    }
    console.log('PASS widths',name);
  }
  async function login(role,destination='/') {
    page=await browser.newPage({viewport:{width:1440,height:900}});
    page.setDefaultTimeout(30000);
    page.on('pageerror',e=>errors.push(e.message));
    await go(destination);
    await field('Email').fill(role+'@example.com');
    await field('Password').fill(secret);
    await button('Sign in').click();
    await button('Sign out').waitFor();
    assert.equal((await read('auth/me')).role,role.replace('-','_'));
    return page;
  }
  const admin=await login('admin','/administration');
  await main().getByRole('link',{name:'Add plant'}).waitFor();
  await widths('administration');
  await page.setViewportSize({width:320,height:800});
  await button('Open navigation').click();
  await page.getByRole('dialog').getByRole('link',{name:'Administration'}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.setViewportSize({width:1440,height:900});
  await main().getByRole('link',{name:'Add plant'}).click();
  await field('Plant name').fill('Validation facility');
  await field('Plant code').fill('KT01');
  await field('Location').fill('South annex');
  const plant=await click('Create plant','plants');
  await main().getByText('Attach document').click();
  await field('Document title').fill('Facility inspection guide');
  await field('Document file').setInputFiles({name:'inspection.md',mimeType:'text/markdown',buffer:Buffer.from('# Inspection guide\nRecord the pump asset tag and inspection date in the log.')});
  await button('Upload document').click();
  await see(/Index ready/);
  await page.reload();
  await see(/Index ready/);
  await widths('plant');
  await go('/administration/machine-types/new');
  await combo('Illustrative model').selectOption('nis_50_32_160');
  await field('Machine type name').fill('Validation pump');
  await field('Type code').fill('KT-PUMP');
  const type=await click('Create machine type','asset-types');
  await button('Impeller').click();
  await field('Function').fill('Transfer energy to the liquid');
  await field('Material').fill('Stainless steel');
  await button('Save component').click();
  await see('Component saved.');
  await page.reload();
  await button('Impeller').click();
  assert.equal(await field('Material').inputValue(),'Stainless steel');
  await button('Isolate component').click();
  await button('Show assembly').waitFor();
  await widths('components');
  await go('/administration/assets/new');
  const home=(await read('plants')).items.find(p=>p.code==='MAIN');
  await combo('Plant').selectOption(String(home.id));
  await combo('Machine type').selectOption(String(type.id));
  await field('Asset name').fill('Validation transfer pump');
  await field('Asset tag').fill('nis-01');
  await see('Tag already in use');
  assert(await button('Register asset').isDisabled());
  await field('Asset tag').fill('kt-401');
  await see('Tag available');
  await widths('registration');
  const asset=await click('Register asset','assets');
  await page.waitForURL('**/assets/'+asset.id);
  await page.reload();
  await button('Impeller').waitFor();
  await main().locator('canvas').first().waitFor();
  assert.equal(asset.tag,'KT-401');
  assert.equal(asset.plant_id,home.id);
  await go('/assets');
  await main().getByRole('link').filter({hasText:'KT-401'}).waitFor();
  console.log('PASS A plant, indexed upload, machine, component, asset and Explorer');
  async function simulate(name,tier,inspect=false) {
    await go('/administration/rules/new?asset='+asset.id);
    await field('Rule name').fill(name);
    await combo('Component').selectOption({label:'Impeller'});
    await combo('Metric').selectOption('vibration');
    await field('Threshold').fill('23');
    await button('Add condition').click();
    await combo('Metric').last().selectOption('motor_current');
    await combo('Operator').last().selectOption('between');
    await field('Threshold').last().fill('18');
    await field('Upper bound').fill('20');
    await combo('Response tier').selectOption(tier);
    if(tier==='emergency') await field(/Emergency SLA/).fill('2');
    if(tier==='workorder') await field(/Automatic approval delay/).fill('3');
    if(inspect) await widths('rule-'+tier);
    const rule=await click('Save rule','rules');
    assert.equal(rule.conditions.length,2);
    await see('Rule saved.');
    await page.reload();
    const row=main().locator('section').filter({has:page.getByRole('heading',{name,exact:true})}).last();
    await row.getByText('Simulate a breach').click();
    const result=await click('Inject demo fault','inject-fault');
    await see('Last simulated sample');
    assert.equal(result.alerts_created.length,1);
    assert.equal(result.work_orders_created.length,tier==='inspection'?0:1);
    await click('Disable','rules/'+rule.id+'/enabled');
    await row.getByRole('button',{name:'Enable',exact:true}).waitFor();
    return result;
  }
  const getOrder=id=>read('work-orders/'+id);
  function hours(order,field,expected,start='created_at') {
    const diff=(Date.parse(order[field])-Date.parse(order[start]))/3600000;
    assert(Math.abs(diff-expected)<0.001,field+' '+diff);
  }
  const emergency=await simulate('Emergency vibration','emergency',true);
  const urgent=await getOrder(emergency.work_orders_created[0].id);
  assert.equal(urgent.status,'OPEN');
  hours(urgent,'sla_deadline',2);
  console.log('PASS B emergency deadline +2 h');
  const warning=await simulate('Review vibration','workorder',true);
  const id=warning.work_orders_created[0].id;
  const pending=await getOrder(id);
  assert.equal(pending.status,'PENDING_APPROVAL');
  hours(pending,'auto_approve_at',3);
  console.log('PASS C pending +3 h');
  async function selectOrder(queue,order) {
    await go('/maintenance?queue='+queue);
    await main().getByRole('list',{name:'Work orders',exact:true}).getByRole('button').filter({hasText:'#'+order+' ·'}).click();
  }
  const approver=await login('approver');
  await selectOrder('pending',id);
  await button('Approve').waitFor();
  await widths('approver');
  await main().getByPlaceholder(/Decision note/).fill('Review accepted');
  await click('Approve',id+'/approve');
  hours(await getOrder(id),'sla_deadline',24,'approved_at');

  await go('about:blank');
  const tech=await login('technician');
  await page.waitForURL('**/maintenance?queue=assigned');
  await page.reload();
  await see('Assigned to me');
  const proof=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const notes='Recorded pump alignment and verified the impeller';
  async function repair(order,capture=false) {
    await selectOrder(order===id?'assigned':'available',order);
    await button('Start work').waitFor();
    if(capture) await widths('technician');
    await click('Start work',order+'/start');
    await main().getByPlaceholder(/Describe checks/).fill(notes);
    await click('Save repair notes',order+'/repair');
    await see(/Repair notes saved for work order/);
    await field(/QA evidence files/).setInputFiles({name:'proof.png',mimeType:'image/png',buffer:proof});
    await click('Submit for QA',order+'/submit-qa');
    assert.equal((await getOrder(order)).status,'SUBMITTED_QA');
  }
  await repair(id,true);
  await go('about:blank');
  page=approver;
  await selectOrder('qa',id);
  await see(notes);
  const history=()=>main().getByRole('list',{name:'Work-order history'});
  await history().getByText('Repair notes saved',{exact:true}).waitFor();
  const evidence=main().getByLabel('Attached evidence files').getByRole('link');
  await evidence.waitFor();
  const download=await page.request.get(new URL(await evidence.getAttribute('href'),url).href);
  assert.deepEqual(await download.body(),proof);
  await main().getByPlaceholder(/Verification notes/).fill('Evidence and alignment verified');
  await shot('review');
  const before=await read('dashboard');
  await click('Close after QA',id+'/qa-close');
  await selectOrder('history',id);
  await page.reload();
  await history().getByText('Closed after QA',{exact:true}).waitFor();
  await shot('lifecycle');
  assert.equal((await getOrder(id)).status,'CLOSED');
  await go('/');
  const after=await read('dashboard');
  assert.equal(after.status_breakdown.work_orders.CLOSED,before.status_breakdown.work_orders.CLOSED+1);
  await see(after.recent_activity.find(a=>a.entity_id===id && a.action==='qa_close').summary);
  console.log('PASS C approval, 24 h SLA, repair, evidence bytes, QA, history and dashboard');

  page=admin;
  const inspection=await simulate('Inspect vibration','inspection');
  const alertId=inspection.alerts_created[0].id;
  await go('/administration/alerts');
  await button('Raise work order').waitFor();
  await widths('alerts');
  const converted=await click('Raise work order',alertId+'/raise-work-order');
  const manual=converted.work_order_id;
  await page.waitForURL('**/maintenance?order='+manual);
  await go('/administration/alerts');
  await see('Work order #'+manual);
  assert.equal(await button('Raise work order').count(),0);
  const retry=await page.request.post(api('alerts/'+alertId+'/raise-work-order'));
  const duplicate=await retry.json();
  assert(duplicate.already_exists && duplicate.work_order_id===manual);
  const separate=await simulate('Check vibration','inspection');
  await go('/maintenance?queue=alerts');
  await combo('Alert status').selectOption('OPEN');
  await page.waitForURL(/status=OPEN/);
  await button('Dismiss alert').click();
  await click('Confirm',separate.alerts_created[0].id+'/dismiss');
  await see(/Alert #\d+ dismissed/);
  await combo('Alert status').selectOption('DISMISSED');
  await main().getByText('DISMISSED',{exact:true}).last().waitFor();
  console.log('PASS D alert only, conversion, retry and dismissal');

  page=tech;
  await repair(manual);
  await go('about:blank');
  page=approver;
  await selectOrder('qa',manual);
  await main().getByPlaceholder(/Why should work pause/).fill('Repeat alignment check');
  await click('Place on hold',manual+'/hold');
  await go('about:blank');
  page=tech;
  await selectOrder('hold',manual);
  await see('Repeat alignment check');
  await click('Start work',manual+'/start');
  assert.equal((await getOrder(manual)).status,'IN_PROGRESS');
  await go('about:blank');
  page=admin;
  const another=await simulate('Secondary review','workorder');
  const rejectId=another.work_orders_created[0].id;
  page=approver;
  await selectOrder('pending',rejectId);
  await button('Reject').click();
  await see('Enter a rejection reason.');
  await main().getByPlaceholder(/Required reason/).fill('Duplicate inspection request');
  await click('Reject',rejectId+'/reject');
  await selectOrder('history',rejectId);
  await history().getByText('Duplicate inspection request',{exact:true}).waitFor();
  assert.equal(await button('Approve').count(),0);
  assert.equal((await getOrder(rejectId)).status,'DISMISSED');
  assert.equal((await page.request.post(api('work-orders/'+rejectId+'/approve'),{data:{}})).status(),400);
  console.log('PASS E hold, resume, required reason, rejection and terminal protection');
  await go('about:blank');
  const manager=await login('plant-admin','/administration/plants');
  await main().getByRole('link',{name:/Main plant/}).click();
  await see(/Only an Admin can change/);
  await main().getByRole('link',{name:'Register asset'}).click();
  assert.equal(await combo('Plant').inputValue(),String(home.id));
  await combo('Machine type').selectOption(String(type.id));
  await field('Asset name').fill('South line validation pump');
  await field('Asset tag').fill('KT-402');
  await see('Tag available');
  assert.equal((await click('Register asset','assets')).plant_id,home.id);
  for(const catalog of ['plants','machine-types']) {
    await go('/administration/'+catalog+'/new');
    await see(/Only an Admin can create/);
  }
  const forbidden={name:'Scope test',plant_id:plant.id,tag:'KT-403',asset_type_id:type.id};
  assert.equal((await page.request.post(api('assets'),{data:forbidden})).status(),403);
  assert.equal((await page.request.post(api('plants'),{data:{name:'Scope test',code:'SCOPE'}})).status(),403);
  await go('/administration/plants/'+plant.id);
  await see(/outside your assigned scope/);
  await manager.close();
  for(page of [approver,tech]) {
    await go('/administration/rules/new');
    await see(/Administration requires Admin/);
    assert.equal(await page.getByRole('link',{name:'Administration',exact:true}).count(),0);
    assert.equal((await page.request.post(api('assets'),{data:{...forbidden,plant_id:home.id}})).status(),403);
  }
  console.log('PASS F own plant, cross-plant and direct route restrictions');

  await go('/knowledge');
  await see('Knowledge Hub');
  await go('/assets');
  await main().getByRole('link').filter({hasText:'NIS-01'}).click();
  await button('Impeller').click();
  await main().getByRole('link',{name:'Open in Copilot'}).click();
  await page.waitForURL(/copilot.*component=impeller/);
  await page.locator('#copilot-component option[value=impeller]').waitFor({state:'attached'});
  assert.equal(await page.locator('#copilot-component').inputValue(),'impeller');
  await field('Ask about maintenance evidence').fill('What is the approved torque for the impeller nut?');
  await button('Ask Copilot').click();
  await main().getByLabel('Trace step timeline').waitFor();
  await main().getByLabel('Copilot abstention').waitFor();
  await shot('copilot');
  await go('/assets');
  await main().getByRole('link').filter({hasText:'NIS-01'}).click();
  await button('Impeller').click();
  await main().getByRole('link',{name:'Create maintenance draft'}).click();
  await page.waitForURL(/maintenance.*component=impeller/);
  await main().locator('form option:checked').filter({hasText:'Impeller'}).waitFor({state:'attached'});
  console.log('PASS G knowledge, selected component, scoped abstention, trace and draft');
  const stream=page.waitForEvent('websocket',ws=>ws.url().endsWith('/ws/live'));
  await go('/assets');
  const closed=(await stream).waitForEvent('close',{timeout:30000});
  await button('Sign out').click();
  await field('Email').waitFor();
  await closed;
  assert(!((await page.locator('body').innerText()).includes('KT-401')));
  assert.equal((await page.request.get(api('auth/me'))).status(),401);
  page=admin;
  await go('/administration/plants');
  await main().getByRole('link',{name:/Main plant/}).waitFor();
  await page.context().clearCookies();
  await main().getByRole('link',{name:'Machine Types'}).click();
  await field('Email').waitFor();
  assert.equal(await button('Sign out').count(),0);
  console.log('PASS logout, WebSocket disposal and session expiry');
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(page?.url(), (await page?.locator('main').innerText({timeout:1000}).catch(()=>''))?.slice(-1200));
  throw error;
} finally {
  try {
    await browser?.close();
    await vite?.close();
  } finally {
    backend.stdin.end();
    assert.equal(await stopped, 0, 'Preview process or temporary database cleanup failed');
    console.log('PASS preview shutdown and cleanup');
  }
}
