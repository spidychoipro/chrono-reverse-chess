const { chromium }=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname, '..');
const server=http.createServer((req,res)=>{const file=path.join(root,req.url.split('?')[0]==='/'?'index.html':req.url.split('?')[0]);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.wasm')?'application/wasm':'text/html');if(file.endsWith('main.js'))return res.end(fs.readFileSync(file,'utf8')+'\nwindow.gameTest={state,Engine,executeMove,doRewind,canRewind,canAiRewind,doRewindAsAi,undoLocal,startNewGame,renderAll,aiThinkAndMove};');fs.createReadStream(file).on('error',()=>res.end()).pipe(res);});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.gameTest&&document.querySelector('#engineNote').textContent.includes('완료'));
 const outcomes=await page.evaluate(()=>{
 const g=window.gameTest,s=g.state,E=g.Engine,results=[];
 function ok(condition,name){if(!condition)throw Error(name);results.push(name);}
 function start(fen){s.mode='local';g.startNewGame();if(fen){s.fen=fen;E.setFen(fen,{resetRepetition:true});g.renderAll();}}
 start();ok(!g.canRewind('w'),'first-move rewind blocked');
 g.executeMove('e2e4');g.doRewind('b');ok(s.rewinds.b===1&&s.fen===E.fen()&&s.fen.includes(' w '),'rewind consumes use and restores turn');
 ok(!g.canRewind('w'),'consecutive rewind blocked');g.executeMove('d2d4');g.doRewind('b');ok(s.rewinds.b===0,'second rewind consumes final use');g.executeMove('c2c4');ok(!g.canRewind('b'),'third rewind blocked');
 start('7k/8/8/5p2/3C4/8/8/K7[] w - - 0 1');const before=s.fen;g.executeMove('d4f5');g.doRewind('b');ok(s.fen===before,'rewind restores captured piece pocket and awakening');
 g.undoLocal();ok(s.fen.includes('A')&&s.history.at(-1).uci==='d4f5','undo rewind restores canceled move history');g.undoLocal();ok(s.fen===before&&s.history.length===0,'undo restored move remains consistent');
 start('7k/8/8/8/8/8/8/K6R[] w - - 0 1');g.executeMove('h1h7');ok(!g.canRewind('b'),'rewind prohibited in check');
 start();s.mode='ai';s.playerColor='w';g.executeMove('e2e4');s.thinking=false;ok(g.canAiRewind(),'AI rewind eligible');g.doRewindAsAi();ok(s.rewinds.b===1&&s.fen.includes(' w '),'AI rewind restores human turn');
 start();s.autoRotate=true;g.executeMove('e2e4');ok(s.boardFlipped&&document.querySelector('#pocketBottomName').textContent==='흑 대기석','rotated pockets follow player');
 start('7k/P7/8/8/8/8/8/K7[] w - - 0 1');return results;
 });
 console.log(outcomes.join('\n'));
 await page.setViewportSize({width:320,height:568});
 await page.evaluate(()=>{let g=gameTest;g.state.mode='local';g.startNewGame();g.state.fen='7k/8/8/8/8/8/8/K7[PNBRCpnbrc] w - - 0 1';g.Engine.setFen(g.state.fen,{resetRepetition:true});g.renderAll();});
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const fit=await page.evaluate(()=>({bottom:document.querySelector('.controls-card').getBoundingClientRect().bottom,overflow:document.documentElement.scrollWidth>innerWidth,board:document.querySelector('.board-shell').getBoundingClientRect().width}));
 assert.ok(fit.bottom<=568);assert.equal(fit.overflow,false);console.log('populated pockets fit 320px screen',fit);
 await page.locator('[data-piece="p"][data-color="w"]').tap();await page.locator('[data-square="d4"]').tap();assert.match(await page.evaluate(()=>gameTest.state.fen),/P/);console.log('touch pocket drop passed');
 await page.locator('#btnSettings').tap();assert.equal(await page.locator('#settingsDialog').evaluate(e=>e.open),true);await page.locator('#btnCloseSettings').tap();
 await page.evaluate(()=>{let g=gameTest;g.startNewGame();g.state.fen='7k/P7/8/8/8/8/8/K7[] w - - 0 1';g.Engine.setFen(g.state.fen,{resetRepetition:true});g.renderAll();});

 await page.locator('[data-square="a7"]').tap();await page.locator('[data-square="a8"]').tap();assert.equal(await page.locator('.promotion-choice').count(),4);await page.locator('.promotion-choice').nth(1).tap();assert.match(await page.evaluate(()=>gameTest.state.fen),/R~/);console.log('touch underpromotion passed');
 await page.evaluate(()=>{gameTest.state.mode='ai';gameTest.state.playerColor='w';gameTest.state.difficulty='master';gameTest.startNewGame();Math.random=()=>0.5;gameTest.executeMove('e2e4');});
 await page.waitForFunction(()=>gameTest.state.history.length===2&&!gameTest.state.thinking,{},{timeout:10000});console.log('AI worker response passed');
 assert.deepEqual(errors,[]);console.log('No browser exceptions');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
