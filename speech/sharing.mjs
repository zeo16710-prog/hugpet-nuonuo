// Only keep explicitly named skills for adjacent turns in the current call.
// Do not turn a wish, a question or somebody else's achievement into a fact.
const skills = '骑自行车|骑单车|骑车|其自行车|游泳|滑冰|滑板|跳绳|拍皮球|拍球|踢足球|打篮球|打羽毛球|系鞋带|弹钢琴|吹笛子|画画|折纸|下棋';
const learned = new RegExp('^(?:今天)?我(?:今天)?(?:终于|刚刚|刚|还|又|也|自己)?学会了?(' + skills + ')了?$');
const other = new RegExp('^我?(弟弟|妹妹|哥哥|姐姐|同桌|朋友)(?:也|刚|已经)?学会了?(' + skills + ')了?$');
const wish = new RegExp('^我(?:也|还)?想学会(' + skills + ')$');
const notYet = new RegExp('^(?:其实|不对)?我(?:今天)?还?没(?:有)?学会(' + skills + ')?(?:刚刚说错了)?$');
const correction = new RegExp('^我?不是学会了?(' + skills + ')(?:而是|是)学会了?(' + skills + ')了?$');
const normalize = name => name === '其自行车' ? '骑自行车' : name;

export function sharingTurn(command, prior) {
  const s = command.replace(/[啊呀呢啦]$/, '');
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
