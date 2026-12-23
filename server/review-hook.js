// Devin 이 run_subagent · edit · write 를 쓰기 직전에 부르는 hook. 우리 화면에서 띄운 Devin 에서만 돈다.
// 사용자 요청 하나에서 같은 파일을 정해진 횟수보다 더 리뷰하려 하면 막는다
const fs = require('fs');
const path = require('path');

const dir = process.env.DEVINUI_DIR;
const read = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const limit = read(path.join(dir, 'review.json'), {}).limit ?? 1; // 0 은 제한 없음
if (!limit) process.exit(0);

const file = path.join(dir, 'reviews', String(input.session_id).replace(/[^\w-]/g, '') + '.json');
let state = read(file, {});
if (state.prompt !== input.prompt_id) state = { prompt: input.prompt_id, edited: [], count: {} }; // 새 요청이면 0 부터
const save = () => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
};
const args = input.tool_input || {};
const base = (name) => String(name).split(/[\\/]/).pop().toLowerCase();

if (input.tool_name !== 'run_subagent') {
  const target = args.file_path || args.path;
  if (target) state.edited.push(base(target));
  save();
  process.exit(0);
}

const reviewer = /review/i.test(args.profile) || (args.profile === 'subagent_general' && /리뷰|review|검토|검수/i.test(args.title));
if (!reviewer) process.exit(0);

const named = `${args.title} ${args.task}`.match(/[\w가-힣-]+(\.[\w-]+)*\.(java|kt|jsx?|tsx?|vue|jsp|xml|sql|py|s?css|html|ya?ml|properties|json|go|rs|cs|php|cpp|c|h)\b/gi) || [];
// 참고로 적은 파일은 빼고, 이번에 고친 파일이 있으면 그것만 센다
const all = [...new Set(named.map(base))];
const changed = all.filter((f) => state.edited.includes(f));
const targets = changed.length ? changed : all.length ? all : ['*'];

if (targets.every((f) => state.count[f] >= limit)) {
  console.log(JSON.stringify({ decision: 'block', reason: `사용자 설정: 요청 하나에서 같은 파일의 리뷰는 ${limit}번까지입니다. 리뷰를 다시 띄우지 말고, 수정한 내용과 남은 지적만 알리고 끝내세요.` }));
} else {
  for (const f of targets) state.count[f] = (state.count[f] || 0) + 1;
  save();
}
