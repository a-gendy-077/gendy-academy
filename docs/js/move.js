// العنوان القديم بيحول على الجديد بنفس الصفحة. البرامج القديمة بتفضل مكانها لحد ما تحدث نفسها منه
if (location.hostname === 'a-gendy-077.github.io' && !window.elgendyDesktop && !window.ElgendyPhone)
  location.replace('https://elgendy-center.gendy-academy.workers.dev/' + (/track/.test(location.pathname) ? 'track' : '') + location.hash);
