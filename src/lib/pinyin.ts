/**
 * Pinyin helpers for search: split joined-up pinyin ("xianni" → "xian ni") and make initials
 * ("Doupo Cangqiong" → "dpcq"), so the ways fans type donghua names still find them.
 */

const SYLLABLES = new Set(
  `a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu ca cai can cang cao ce cen ceng
  cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu
  cuan cui cun cuo da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo e
  ei en eng er fa fan fang fei fen feng fo fou fu ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan
  guang gui gun guo ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo ji jia jian
  jiang jiao jie jin jing jiong jiu ju juan jue jun ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan
  kuang kui kun kuo la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu long lou lu lv luan lue
  lve lun luo ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu na nai nan nang nao ne nei
  nen neng ni nian niang niao nie nin ning niu nong nou nu nv nuan nue nve nuo o ou pa pai pan pang pao pei pen
  peng pi pian piao pie pin ping po pou pu qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun ran rang
  rao re ren reng ri rong rou ru ruan rui run ruo sa sai san sang sao se sen seng sha shai shan shang shao she shei
  shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo ta tai tan tang tao
  te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo wa wai wan wang wei wen weng wo wu xi xia xian xiang
  xiao xie xin xing xiong xiu xu xuan xue xun ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun za zai zan
  zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang
  zhui zhun zhuo zi zong zou zu zuan zui zun zuo`.split(/\s+/),
);

/** Split a word of joined pinyin into syllables, or null if it isn't pinyin. Fewest syllables wins. */
export function splitPinyin(word: string): string[] | null {
  const w = word.toLowerCase();
  if (!/^[a-z]+$/.test(w)) return null;
  const best: (string[] | null)[] = Array(w.length + 1).fill(null);
  best[0] = [];
  for (let i = 1; i <= w.length; i++)
    for (let j = Math.max(0, i - 6); j < i; j++) {
      const prev = best[j];
      if (!prev || !SYLLABLES.has(w.slice(j, i))) continue;
      if (!best[i] || prev.length + 1 < best[i]!.length) best[i] = [...prev, w.slice(j, i)];
    }
  return best[w.length];
}

/** "xianni" → "xian ni"; null when the query isn't one run of joined pinyin (or is a single syllable). */
export function spacedPinyin(q: string): string | null {
  const s = splitPinyin(q.trim());
  return s && s.length > 1 ? s.join(" ") : null;
}

/** First letters of every word, and of every pinyin syllable: "Doupo Cangqiong" → ["dc", "dpcq"]. */
export function initialsOf(title: string): string[] {
  const words = title.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  if (words.length < 2 && !(words[0] && (splitPinyin(words[0])?.length ?? 0) > 1)) return [];
  const byWord = words.map((w) => w[0]).join("");
  const bySyllable = words.map((w) => (splitPinyin(w) ?? [w]).map((s) => s[0]).join("")).join("");
  return [...new Set([byWord, bySyllable])];
}
