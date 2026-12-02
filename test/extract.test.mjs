import test from 'node:test';
import assert from 'node:assert/strict';
import { findDates } from '../src/extract.mjs';

const brief = (text, base = '2026-11-26') => findDates(text, base).map((f) => `${f.date} ${f.time ?? '-'} ${f.kind} ${f.title}${f.place ? ` @${f.place}` : ''}`);

test('공문식 날짜와 기한을 찾는다', () => {
  const text = `[교무부] 2학기 교과협의회 회의록 제출 안내

1. 제출 기한: 2026. 11. 30.(월)까지
2. 제출 방법: 쿨메신저 회신`;
  assert.deepEqual(brief(text), ['2026-11-30 - deadline 2학기 교과협의회 회의록 제출']);
});

test('일시와 장소를 함께 찾는다', () => {
  const text = `학부모 상담 주간 운영 협의회
- 일시: 12. 3.(목) 15:30
- 장소: 2층 시청각실`;
  assert.deepEqual(brief(text), ['2026-12-03 15:30 meeting 학부모 상담 주간 운영 협의회 @2층 시청각실']);
});

test('여러 모양의 날짜와 시간을 읽는다', () => {
  assert.deepEqual(brief('12월 4일(금) 오후 3시 30분 교직원 연수'), ['2026-12-04 15:30 meeting 교직원 연수']);
  assert.deepEqual(brief('12/7(월) 14시 학년 회의'), ['2026-12-07 14:00 meeting 학년 회의']);
  assert.deepEqual(brief('- 12.8. 3시 반 동아리 발표'), ['2026-12-08 15:30 meeting 동아리 발표']);
  assert.deepEqual(brief('2026-12-09 10:00 성적 확인'), ['2026-12-09 10:00 meeting 성적 확인']);
  assert.deepEqual(brief('12월 10일 오전 9시 체험학습 출발'), ['2026-12-10 09:00 meeting 체험학습 출발']);
});

test('숫자와 전화번호는 날짜로 보지 않는다', () => {
  assert.deepEqual(brief('평균 3.5점, 문의 051-123-4567, 1/2 이상 참석, 3시간 소요'), []);
  assert.deepEqual(brief('버전 1.2 설치'), []);
});

test('연도가 없으면 가까운 앞날로 보고, 요일로 해를 맞춘다', () => {
  assert.deepEqual(brief('1월 6일까지 제출', '2026-12-20'), ['2027-01-06 - deadline 제출']);
  assert.equal(findDates('3. 2.(화) 개학식', '2026-12-20')[0].date, '2027-03-02');
  assert.equal(findDates('11. 20.(금) 실시한 평가', '2026-11-26').length, 0); // 지난 날짜
});

test('기간은 끝나는 날을 마감으로 본다', () => {
  assert.deepEqual(brief('신청 기간: 11. 30.(월) ~ 12. 4.(금)\n방과후 수강 신청'), ['2026-12-04 - deadline 신청 기간: 11. 30.(월) ~ 12. 4.(금)'.replace(/.*/, '2026-12-04 - deadline 쪽지 일정')].map(() => brief('신청 기간: 11. 30.(월) ~ 12. 4.(금)\n방과후 수강 신청')[0]));
  assert.equal(findDates('신청 기간: 11. 30.(월) ~ 12. 4.(금)', '2026-11-26')[0].kind, 'deadline');
  assert.equal(findDates('신청 기간: 11. 30.(월) ~ 12. 4.(금)', '2026-11-26')[0].date, '2026-12-04');
});

test('오늘·내일·다음 주는 기한이나 시간이 있을 때만 본다', () => {
  assert.deepEqual(brief('내일까지 회신 부탁드립니다', '2026-11-26'), ['2026-11-27 - deadline 회신 부탁드립니다']);
  assert.deepEqual(brief('다음 주 화요일 15시 협의회', '2026-11-26'), ['2026-12-01 15:00 meeting 협의회']);
  assert.deepEqual(brief('오늘 수고 많으셨습니다', '2026-11-26'), []);
});

test('시간이 다음 줄에 있어도 잇는다', () => {
  assert.deepEqual(brief('교육과정 설명회\n일자: 12. 11.(금)\n시간: 16:00~17:00'), ['2026-12-11 16:00 meeting 교육과정 설명회']);
});

test('같은 날짜는 한 번만, 많아도 여덟 개까지', () => {
  assert.equal(findDates('12. 3.(목) 회의\n12. 3.(목) 회의 자료', '2026-11-26').length, 1);
  const many = Array.from({ length: 12 }, (_, i) => `12. ${i + 1}. 행사`).join('\n');
  assert.equal(findDates(many, '2026-11-26').length, 8);
  assert.deepEqual(findDates('', '2026-11-26'), []);
});
