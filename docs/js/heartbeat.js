// بيحافظ على الاتصال شغال والصفحة متصغرة، لأن المتصفح بيبطأ التوقيت جوه الصفحة نفسها
let timer;
onmessage = e => { if (e.data.event === 'start') { clearInterval(timer); timer = setInterval(() => postMessage({ event: 'keepAlive' }), e.data.interval); } };
