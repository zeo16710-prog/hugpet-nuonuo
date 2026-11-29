const button=document.querySelector('#download'),statusText=document.querySelector('#status'),progress=document.querySelector('#progress'),openLink=document.querySelector('#open');
let worker,downloading=false;
function send(type){const active=navigator.serviceWorker.controller||worker;if(active&&active.state!=='redundant')active.postMessage({type});}
navigator.serviceWorker?.addEventListener('controllerchange',()=>{worker=navigator.serviceWorker.controller;send(downloading?'offline-download':'offline-status');});
function ready(){button.hidden=true;progress.hidden=true;openLink.hidden=false;statusText.textContent='离线内容已准备好。可以先打开诺诺，再断网重新打开验证。';}
navigator.serviceWorker?.addEventListener('message',event=>{
 const data=event.data;
 if(data.type==='offline-status'&&data.ready){downloading=false;ready();}
 if(data.type==='offline-progress'){progress.hidden=false;progress.max=data.total;progress.value=data.done;statusText.textContent=`正在下载 ${data.done} / ${data.total}，请保持页面打开。`;}
 if(data.type==='offline-error'){downloading=false;button.disabled=false;button.textContent='继续下载';statusText.textContent=data.message;}
});
button.onclick=()=>{downloading=true;button.disabled=true;button.textContent='正在下载…';statusText.textContent='开始准备离线素材…';send('offline-download');};
(async()=>{
 if(!isSecureContext||!('serviceWorker'in navigator)){statusText.textContent='请通过正式 HTTPS 地址，在 Safari 或电脑浏览器打开。文件预览不支持安装。';button.textContent='当前无法安装';return;}
 try{const pending=await navigator.serviceWorker.register('./sw.js');await pending.update();const registration=await navigator.serviceWorker.ready;worker=registration.active;button.disabled=false;button.textContent='下载离线内容';statusText.textContent='约 100 MB，建议连接 Wi-Fi。';worker.postMessage({type:'offline-status'});}
 catch{button.textContent='请刷新重试';statusText.textContent='离线服务未能启动，请检查网络或浏览器设置。';}
})();
