// ماركات العربيات: نفس الماركة مهما اتكتبت، عربي أو إنجليزي أو بإملا مختلفة. اللي مش معروفة بتبقى ماركة لوحدها باسمها
const BRANDS = Object.entries({
  toyota: 'تويوتا,تيوتا,تويوتي,طويوطا,تايوتا', kia: 'كيا,كيه,كيى', hyundai: 'هيونداي,هونداي,هيونداى,هيوندا,هيواندي,هيوندي,hundai,hyundi,hyunday,hiundai', honda: 'هوندا', nissan: 'نيسان,نيسن', chevrolet: 'شيفروليه,شيفورليه,شفروليه,شيفرولية,شيفرولي,شيفورلية,chevy,chevorlet', daewoo: 'دايو,دايوو',
  mitsubishi: 'ميتسوبيشي,متسوبيشي,ميتسوبيشى,ميتسوبيش', mazda: 'مازدا', suzuki: 'سوزوكي', subaru: 'سوبارو', isuzu: 'ايسوزو,إيسوزو', daihatsu: 'دايهاتسو', lexus: 'لكزس,ليكزس', infiniti: 'انفينيتي,انفنيتي',
  mercedes: 'مرسيدس,مرسيدس بنز,مارسيدس,بنز,mercedes benz,benz', bmw: 'بي ام دبليو,بى ام دبليو,بي ام,بى ام,بي إم,بي ام دابليو', audi: 'اودي,أودي', volkswagen: 'فولكس فاجن,فولكس,فولكسفاجن,فولكس واجن,vw', opel: 'أوبل,اوبيل', skoda: 'سكودا,اسكودا', seat: 'سيات', porsche: 'بورش', mini: 'ميني,ميني كوبر,mini cooper',
  renault: 'رينو', peugeot: 'بيجو,بيجوه', citroen: 'ستروين,سيتروين', fiat: 'فيات', alfa: 'ألفا روميو,الفا,alfa romeo', lada: 'لادا', volvo: 'فولفو', jaguar: 'جاجوار', landrover: 'لاند روفر,لاندروفر,رينج روفر,رنج روفر,رينج,land rover,range rover',
  ford: 'فورد', jeep: 'جيب', dodge: 'دودج', chrysler: 'كرايسلر', cadillac: 'كاديلاك', gmc: 'جي ام سي,جى ام سى',
  mg: 'إم جي,ام جي,ام جى,إم جى', chery: 'شيري,شيرى', geely: 'جيلي,جيلى', byd: 'بي واي دي,بى واى دى', brilliance: 'بريليانس,بريلانس', jac: 'جاك', haval: 'هافال', changan: 'شانجان', baic: 'بايك', speranza: 'سبرانزا,اسبرانزا', dfsk: 'دي اف اس كي', jetour: 'جيتور', proton: 'بروتون', ssangyong: 'سانج يونج,سانجيونج',
}).map(([key, names]) => { const list = names.split(','); return { key, name: list[0], all: [key, ...list].map(plain) }; });

function plain(t) { return t.normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u0655\u0640]/g, '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[-_.\s]+/g, ' ').trim(); }
const known = new Map();
export function makeOf(text) {
  const raw = (text || '').trim().replace(/\s+/g, ' '), t = plain(raw); if (!t) return { key: 'none', name: 'من غير ماركة' };
  if (known.has(t)) return known.get(t);
  const find = w => BRANDS.find(b => b.all.some(a => w === a || w.startsWith(a + ' '))), b = find(t) || (t.startsWith('ال') && find(t.slice(2)));
  const made = b ? { key: b.key, name: b.name } : { key: encodeURIComponent(t), name: raw };
  known.set(t, made); return made;
}
export const makeNames = BRANDS.map(b => b.name);
// تقسيم أي قايمة بالماركة، بترتيب الاسم
export function byMake(list, textOf) {
  const all = new Map();
  for (const r of list) { const m = makeOf(textOf(r)); if (!all.has(m.key)) all.set(m.key, { ...m, rows: [] }); all.get(m.key).rows.push(r); }
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}
