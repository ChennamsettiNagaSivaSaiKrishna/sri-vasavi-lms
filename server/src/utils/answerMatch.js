// Is a student's answer right? One rule for marking, the student report, the Results file and the integrity report.
//  - multiple choice and true / false: the answer is the ORIGINAL option index, compared with the key
//  - typed answer: the text is compared with each accepted answer, ignoring capital letters (unless the question says they must match), spaces at
//    the ends, repeated spaces inside and one full stop at the end; two numbers match by value (0.50 = .5 = 0.5)
const NUM = /^[-+]?(\d+(\.\d*)?|\.\d+)$/;
const MAX_TYPED = 300;

function norm(text, matchCase) {
  const t = String(text == null ? '' : text).normalize('NFKC').trim().replace(/\s+/g, ' ').replace(/\.$/, '').trim();
  return matchCase ? t : t.toLowerCase();
}

function typedRight(b, ans) {
  if (typeof ans !== 'string') return false;
  const a = norm(ans, b.matchCase);
  if (!a) return false;
  return (b.accepted || []).some((x) => {
    const y = norm(x, b.matchCase);
    return NUM.test(a) && NUM.test(y) ? Number(a) === Number(y) : a === y;
  });
}

const right = (b, ans) => (ans == null ? false : b.kind === 'typed' ? typedRight(b, ans) : ans === b.answer);
// two students gave the same answer (the integrity report's "same wrong answers")
const same = (b, x, y) => (b.kind === 'typed' ? norm(x, b.matchCase) === norm(y, b.matchCase) : x === y);

module.exports = { norm, right, same, MAX_TYPED };
