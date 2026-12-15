// 모듈이 함께 보는 상태

const state = { hub: null }; // hub: 실행 중인 devin acp 프로세스
const sessions = new Map(); // sid -> 이 서버에서 연 대화
const clients = new Set(); // 연결된 화면

module.exports = { state, sessions, clients };
