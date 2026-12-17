import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const bank=JSON.parse(html.split('window.nonoCalls=')[1].split(';window.nonoLines=')[0]);
const code=html.slice(html.indexOf('const nonoProfiles = ['),html.indexOf('window.hugpetReplies = makeNonoReplies'));
function fixture(fetch=async url=>({ok:true,arrayBuffer:()=>url})) {
  const sources=[];
  const window={};
  const context={state:'running',decodeAudioData:url=>url,
    createBufferSource(){
      const node={connect(){},disconnect(){},start(){sources.push(node)},stop(){node.stopped=true}};
      return node;
    },
    createGain:()=>({gain:{},connect(){},disconnect(){}})};
  const player=runInNewContext(code+'makeNonoReplies(bank,nonoProfiles,()=>window.profile)',{
    bank,window,document:{hidden:false},fetch,setTimeout,clearTimeout,AbortController
  });
  async function play(line,repeat=false) {
    const result=player.play(line,{context,repeat});
    await new Promise(resolve=>setImmediate(resolve));
    const node=sources.at(-1);
    node.onended();
    assert.equal(await result,true);
    return node.buffer;
  }
  return {window,context,player,sources,play};
}

test('each applied voice plays its own original shelf recordings, with exact replay',async()=>{
  const {window,play}=fixture();
  for(const id of ['warm','bright','soft']){
    window.profile=id;
    for(const [mood,line] of [['tap','呀，怎么啦？'],['hum','嗯嗯，你说。'],['rest','你心里有点着急。']]){
      const heard=new Set();
      for(let i=0;i<3;i++) {
        const file=await play(line);
        assert.ok(bank[id][mood].includes(file));
        assert.equal(readFileSync(new URL('../'+file,import.meta.url)).toString('ascii',0,4),'RIFF');
        assert.equal(await play(line,true),file);
        heard.add(file);
      }
      assert.equal(heard.size,3);
    }
  }
  window.profile='warm';
  assert.ok(bank.warm.hum.includes(await play('嗯嗯',true)));
});

test('stopping a cue cancels both delayed downloads and an already playing clip',async()=>{
  let complete;
  const {player,context,sources}=fixture(url=>new Promise(resolve=>{complete=()=>resolve({ok:true,arrayBuffer:()=>url})}));
  const pending=player.play('嗯',{context});
  player.stop();
  complete();
  assert.equal(await pending,false);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sources.length,0);
  const running=player.play('呀',{context});
  complete();
  await new Promise(resolve=>setImmediate(resolve));
  player.stop();
  assert.equal(await running,false);
  assert.equal(sources[0].stopped,true);
  assert.equal(sources[0].onended,null);
});

test('a failed recording ends promptly and never falls back to system narration',async()=>{
  const {player,context,sources}=fixture(async()=>({ok:false}));
  assert.equal(await player.play('嗯',{context}),false);
  assert.equal(sources.length,0);
});
