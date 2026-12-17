import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {encode,normalize,segments} from '../speech/voice/mandarin.mjs';
import {plan,styles} from '../speech/voice/sentences.mjs';
import {clips} from '../speech/voice/phrases.mjs';

test('both parts of the greeting and all packaged phrases are playable without starting inference',()=>{
  const greeting=plan('嗨，我是诺诺。想听个小故事，还是说说你那边的事？');
  assert.equal(greeting.length,2);
  assert.ok(greeting.every(p=>p.path));
  assert.ok(Object.keys(clips).length>=140);
  for(const [text,name] of Object.entries(clips)){
    const parts=plan(text);
    assert.equal(parts.length,1,text);
    assert.ok(parts[0].path.endsWith('/clips/'+name+'.wav'),text);
    const wav=readFileSync(new URL(parts[0].path));
    assert.equal(wav.toString('ascii',0,4),'RIFF');
    assert.equal(wav.toString('ascii',8,12),'WAVE');
    assert.equal(wav.readUInt32LE(4),wav.length-8);
    assert.ok(wav.length>3000);
  }
});

test('novel Mandarin preserves its final question and uses the local voice dictionary',()=>{
  const line='画里的小猫戴着蓝色帽子。你觉得它会不会喜欢那顶特别特别好看的小帽子，还是想送给它的小伙伴呢？';
  assert.equal(plan(line)[0].path,null);
  assert.equal(segments(line).join(''),normalize(line));
  const dict=JSON.parse(readFileSync(new URL('../speech/voice/mandarin.json',import.meta.url)));
  for(const part of segments(line)){
    const {x,tones}=encode(part,dict);
    assert.equal(x.length,tones.length);
    assert.ok(x.length>=9 && x.length<=125);
    assert.ok(x.every(i=>Number.isInteger(i)&&i>=0&&i<112));
    assert.ok(tones.every(i=>Number.isInteger(i)&&i>=0&&i<=5));
  }
  const model=readFileSync(new URL('../speech/voice/model.int8.onnx',import.meta.url));
  assert.equal(createHash('sha256').update(model).digest('hex'),'f085f5079e05f039b800aeb542f5253c26a303211b0c6465d0d9387977855a63');
});

test('speech profiles preserve three distinct pitch and timbre settings',()=>{
  assert.ok(styles.soft.rate<styles.warm.rate&&styles.warm.rate<styles.bright.rate);
  assert.ok(styles.soft.shelf<styles.warm.shelf&&styles.warm.shelf<styles.bright.shelf);
  assert.ok(styles.soft.pause>styles.bright.pause);
});
