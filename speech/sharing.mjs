// Only keep explicitly named skills for adjacent turns in the current call.
// Do not turn a wish, a question or somebody else's achievement into a fact.
const skills = '骑自行车|骑单车|骑车|其自行车|游泳|滑冰|滑板|跳绳|拍皮球|拍球|踢足球|打篮球|打羽毛球|系鞋带|弹钢琴|吹笛子|画画|折纸|下棋';
const learned = new RegExp('^(?:今天)?我(?:今天)?(?:终于|刚刚|刚|还|又|也|自己)?学会了?(' + skills + ')了?$');
const other = new RegExp('^我?(弟弟|妹妹|哥哥|姐姐|同桌|朋友)(?:也|刚|已经)?学会了?(' + skills + ')了?$');
const wish = new RegExp('^我(?:也|还)?想学会(' + skills + ')$');
const notYet = new RegExp('^(?:其实|不对)?我(?:今天)?还?没(?:有)?学会(' + skills + ')?(?:刚刚说错了)?$');
const correction = new RegExp('^我?不是学会了?(' + skills + ')(?:而是|是)学会了?(' + skills + ')了?$');
const normalize = name => name === '其自行车' ? '骑自行车' : name;

// In Mandarin speech 他/她/它 sound the same. Resolve them only after the
// child has introduced an animal, and never treat its nickname as the child.
function observation(s, previous) {
  // Only disambiguate a first-person sound in a complete sighting sentence.
  s = s.replace(/^[火或](?=(?:今天|刚才)?在)/,'我');
  const found = /^(?:今天|刚才)?我(?:今天|刚才)?(?:在(?:花园|公园|院子|草丛|草地|路边|树下|窗台)(?:里|上)?)?(?:发现|看见|看到|遇到)了?一(?:只|条)(小?(?:蜗牛|兔子|松鼠|乌龟|蚂蚁|蝴蝶|猫咪|猫|狗|鸟|鱼|瓢虫|青蛙|蜻蜓|刺猬))$/.exec(s);
  if (found) return {reply:'你发现了' + found[1] + '呀！它在做什么呢？',facts:{sharing:{animal:found[1]}}};
  // A classifier can survive even if the species was mistranscribed. Leave
  // the species unspecified. A later explicit name can still be understood.
  if (/^(?:今天|刚才)?我(?:今天|刚才)?(?:在[\u4e00-\u9fff]{1,6})?(?:发现|看见|看到|遇到)了?一只小[\u4e00-\u9fff]{1,3}$/.test(s)) {
    return {reply:'你发现它的时候，它在做什么呢？',facts:{sharing:{unidentified:true}}};
  }
  if (previous?.unidentified && /^[我火或]给[它他她](?:起|取)了(?:一)?个名字叫[\u4e00-\u9fff]{1,5}$/.test(s)) {
    previous={animal:'它'};
  }
  if (!previous?.animal) return null;
  const {animal,nickname} = previous;
  const subject = nickname || animal;
  const say = (reply,update) => ({reply,facts:{sharing:{...previous,...update}}});
  const place = /^(?:其实)?[它他她]在(树下|草地上|树上|花盆里|石头上|窗台上|草丛里|水里)不是在(?:树下|草地上|树上|花盆里|石头上|窗台上|草丛里|水里)$/.exec(s);
  if (place) return say('哦，' + subject + '在' + place[1] + '。',{place:place[1]});
  if (previous.place && /^(?:你还?记得)?[它他她]在哪(?:儿|里)?[吗么]?$/.test(s)) {
    return say('你说' + subject + '在' + previous.place + '。');
  }
  const named = /^[我火或](?:又|重新)?给[它他她](?:起|取|改|换)了(?:一)?个名字叫([\u4e00-\u9fff]{1,5})$/.exec(s);
  if (named) return say(nickname ? '好，' + animal + '现在叫' + named[1] + '。' :
    animal + '有名字啦，叫' + named[1] + '！',{nickname:named[1]});
  // Unmarked corrections need an explicit link to the last name. Do not
  // interpret "我说的是明天不是今天" or a child's own name as a rename.
  if (nickname) {
    const correction = s.replace(/^(?:不对[啊呀]?|你听错了|我说错了)/,'');
    const oldFirst = /^(?:[他她它])?不(?:是)?[叫较]([\u4e00-\u9fff]{1,5}?)是?叫([\u4e00-\u9fff]{1,5})$/.exec(correction);
    const newFirst = /^(?:我说的是|是|[他她它]叫)([\u4e00-\u9fff]{1,5}?)不(?:是叫|是|叫)([\u4e00-\u9fff]{1,5})$/.exec(correction);
    const oldName = oldFirst?.[1] || newFirst?.[2];
    const nextName = oldFirst?.[2] || newFirst?.[1];
    if ((oldName===nickname || nextName===nickname) &&
        ![oldName,nextName].some(name=>/^(?:我|你|他|她|它|自己|别人)$/.test(name))) {
      return say('哦，' + animal + '叫' + nextName + '。',{nickname:nextName});
    }
  }
  if (/^(?:你还?记得)?[它他她](?:现在)?叫什么(?:名字)?[吗么]?$/.test(s)) {
    return say(nickname ? '你给' + animal + '起的名字是' + nickname + '。' : '我记得你说的是' + animal + '，名字还没听到。');
  }
  const moving = /^[它他她](爬|跑|飞|游|走|跳)[得的](很|特别|好|有点)(快|慢|高|远)$/.exec(s);
  if (moving) return say(subject + moving[1] + '得' + moving[2] + moving[3] + '。');
  if (/^[它他她]一碰就缩回去[了啦]?$/.test(s)) return say('咻，一碰，' + subject + '就缩回去了。');
  const touch = /^我没(?:有)?碰[它他她]是((?:一片)?(?:叶子|树叶|落叶)|(?:一根)?小草)碰到?了[它他她]$/.exec(s);
  if (touch) return say('哦，是' + touch[1] + '碰到了' + subject + '。');
  if (/^(?:后来)?[它他她]又?伸出头来?了$/.test(s)) return say(subject + '又探出小脑袋了！');
  if (/^我(?:最|特别|很)?喜欢[它他她](?:的|那)?(?:两个|两只|一对)?小?触角$/.test(s)) return say('原来你喜欢的是' + subject + '的小触角呀。');
  if (/^我没(?:有)?说[它他她]是我的宠物$/.test(s)) return say('对，你只说看到了' + animal + '。');
  if (/^明天我还想去看看[它他她]$/.test(s)) return say('希望明天你还能遇见' + subject + '。');
  if (/^我只想看着[它他她]慢慢爬$/.test(s)) return say('好呀，你慢慢看，我先安静一会儿。');
  const seen = /^你也?见过小?(.+?)[吗么]$/.exec(s);
  if (seen && seen[1]===animal.replace(/^小/,'')) {
    return say('我没有亲眼见过' + animal + '，是听你讲才知道的。');
  }
  return null;
}

// A comparison belongs to the cloud. Do not turn “looks like” into
// an assertion about a real object, or claim to see what the child sees.
function cloudTurn(s, prior) {
  const say = (reply,shape) => ({reply,facts:{sharing:{cloud:true,shape}}});
  if (/^我(?:刚才)?(?:看见|看到|发现)(?:了)?(?:天上有|天空中有)?一朵(?:白云|云朵?)$/.test(s)) {
    return say('天上有一朵云呀，我跟着你一起想象。');
  }
  if (!prior?.cloud) return null;
  const shape = /^(?:后来|风[一易]吹)?(?:[它他她]|那朵云)?(?:看起来|又|就)?(?:像|变成|变得像)(?:一?[个各条艘只座块朵])?(小?船|大?面包|小?兔子|大?象|小?猫|小?狗|小?鱼|小?鸟|棉花糖|城堡|恐龙|小?汽车|大?山)了?$/.exec(s);
  if (shape) {
    const next = shape[1];
    return say(prior.shape && prior.shape!==next ?
      '刚才那朵云像' + prior.shape + '，现在又像' + next + '了！' :
      '这朵云看着像' + next + '呀。', next);
  }
  if (/^我觉得(?:真|挺|特别|很|好)?(?:好玩|有趣)的?$/.test(s)) {
    return say('看云变来变去，像在玩猜形状的游戏。',prior.shape);
  }
  if (/^你觉得(?:[它他她]|那朵云)还?像什么$/.test(s)) {
    return say('听你这么说，我想到了一只慢慢飘过天空的' + (prior.shape==='小鱼'?'小鲸鱼':'小鱼') + '。',prior.shape);
  }
  if (/^你也?(?:看到|看见)那朵云了?[吗么]$/.test(s)) {
    return say('我看不到你那边的天空，只能听你描述，再想象它的样子。',prior.shape);
  }
  return null;
}

export function sharingTurn(command, prior) {
  const s = command.replace(/[啊呀呢啦]$/, '');
  const seen = observation(s,prior) || cloudTurn(s,prior);
  if (seen) return seen;
  if (prior?.animal || prior?.cloud) prior = undefined;
  const say = (reply, changes) => ({reply, facts:{sharing:{...prior,...changes}}});
  const items = prior?.items || [];
  const last = items.at(-1);
  if (/^(?:今天)?我(?:今天)?(?:有(?:个|一个)好消息|有(?:件|一件)开心的事)(?:想告诉你|要告诉你)?$/.test(s)) {
    return say('好消息呀，我想听！', {items:[],opening:true});
  }
  if (/^我今天(?:特别|好|很|真)开心$/.test(s)) {
    return say('听你这么说，我也跟着开心啦！', {items:[],opening:true});
  }
  if (prior?.opening && /^(?:你)?猜(?:猜看|一猜|猜|发生了什么事(?:情)?)$/.test(s)) {
    return say('我猜，是有件盼了好久的事终于办成了？', {opening:false});
  }

  const someone = other.exec(s);
  if (someone) return say('你说的是你' + someone[1] + '学会了' + normalize(someone[2]) + '呀。',{items,opening:false});
  const want = wish.exec(s);
  if (want) return say('你想学会' + normalize(want[1]) + '呀。',{items,opening:false});
  const match = learned.exec(s);
  if (match) {
    const name = normalize(match[1]);
    const next = [...items.filter(item=>item!==name),name].slice(-4);
    const reply = items.includes(name) ? '嗯，我记得，是' + name + '。' :
      items.length ? '你还学会了' + name + '呀！' : '你学会' + name + '啦！我真替你高兴。';
    return say(reply,{items:next,opening:false});
  }
  const denial = notYet.exec(s);
  if (denial && (denial[1] || last)) {
    const name = normalize(denial[1] || last);
    return say('嗯，' + name + '还没学会。可以慢慢来。',
      {items:items.filter(item=>item!==name),opening:false});
  }
  if (!prior) return null;
  const change = correction.exec(s);
  if (change && items.includes(normalize(change[1]))) {
    const name = normalize(change[2]);
    const keep = items.filter(item=>item!==normalize(change[1]) && item!==name);
    return say('哦，你学会的是' + name + '。',{items:[...keep,name]});
  }
  if (/^(?:那|你(?:还)?记得)?我(?:今天|刚才)?学会了?(?:什么|哪两样|几件事)了?[吗么]?$/.test(s)) {
    if (!last) return say('我还没听清你学会了什么。');
    const list = items.length>1 ? items.slice(0,-1).join('、') + '和' + last : last;
    return say('你说你学会了' + list + '。');
  }
  if (!last) return null;
  const feeling = /^我?(?:刚开始|一开始|刚学的时候)我?(?:有一点|有点儿?|还|很|特别)?(害怕|怕|紧张)$/.exec(s);
  if (feeling) return say('刚学' + last + '的时候，你也会' + (feeling[1]==='紧张'?'紧张':'害怕') + '呀。');
  if (/^骑/.test(last) && /^(?:后来)?(?:我)?(?:爸爸|妈妈)(?:来|就)?松手了我还在往前[骑急]$/.test(s)) {
    return say('手松开了，你还在自己往前骑！那一小段路，是你自己骑的。');
  }
  if (/^[我火]?练了(?:好多|好几|很多)(?:遍|次|天)(?:才(?:学会|成功)(?:的|了)?)?$/.test(s)) {
    return say('原来你练了这么多' + (s.includes('天')?'天':'回') + '，才学会' + last + '。');
  }
  const witness = /^我?(妈妈|爸爸|爷爷|奶奶|外婆|外公|老师|姐姐|哥哥|同桌)也?(?:看见|看到)了$/.exec(s);
  if (witness) return say('你' + witness[1] + '也看见你' + last + '了呀。');
  if (/^你(?:也|会)?替我(?:高兴|开心)[吗么]$/.test(s)) return say('会呀！你学会了' + last + '，我真替你开心。');
  return null;
}
