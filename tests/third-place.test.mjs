import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, createCompetitionSeason, migrateState, resetCompetition } from '../public/core.mjs';
import { createKnockoutStage, getKnockoutBracket, getKnockoutSummary, getKnockoutFairPlay,
  setKnockoutTeam, setKnockoutScore, setKnockoutPenalties, setKnockoutCards } from '../public/knockout.mjs';
import { buildKnockoutPoster } from '../public/poster.mjs';
import { validSnapshot } from '../public/snapshot.mjs';
import { contentFingerprint } from '../public/state-content.mjs';

const score = (stage, id, home, away, leg = 0) => {
  setKnockoutScore(stage, id, leg, 'home', home);
  return setKnockoutScore(stage, id, leg, 'away', away);
};
function semifinalists(id) {
  const stage = createKnockoutStage(id, '淘汰赛测试');
  const first = stage.rounds[0];
  for (const [i, bye] of (first.byes ?? []).entries()) setKnockoutTeam(stage, { byeId: bye.id, name: `轮空${i + 1}` });
  first.matches.forEach((match, i) => {
    setKnockoutTeam(stage, { matchId: match.id, name: `主队${i + 1}` });
    setKnockoutTeam(stage, { matchId: match.id, side: 'away', name: `客队${i + 1}` });
  });
  for (const round of stage.rounds.slice(0, -2)) for (const match of round.matches) score(stage, match.id, 1, 0);
  return stage;
}
function completeSemifinals(stage) {
  for (const match of stage.rounds.at(-2).matches) for (let i = 0; i < match.legs.length; i++) score(stage, match.id, 1, 0, i);
}

test('男女足季军赛只在半决赛分出胜负后接收负者，支持点球和公平竞赛积分', () => {
  for (const id of ['men-freshman-cup', 'women-pku-cup']) {
    const stage = semifinalists(id), thirdId = stage.thirdPlace.id;
    const before = JSON.stringify(stage);
    assert.equal(getKnockoutBracket(stage).thirdPlace.home.name, '');
    assert.equal(JSON.stringify(stage), before, '渲染派生对阵不修改原始数据');
    assert.throws(() => score(stage, thirdId, 1, 0), /两支球队/);
    completeSemifinals(stage);
    const bracket = getKnockoutBracket(stage), semis = bracket.rounds.at(-2).matches;
    assert.equal(bracket.thirdPlace.home.name, semis[0].away.name);
    assert.equal(bracket.thirdPlace.away.name, semis[1].away.name);
    assert.equal(bracket.thirdPlace.legs.length, 1);
    score(stage, stage.rounds.at(-1).matches[0].id, 2, 0);
    score(stage, thirdId, 1, 1);
    setKnockoutPenalties(stage, thirdId, 'home', 4);
    assert.equal(getKnockoutBracket(stage).thirdPlace.winnerName, '');
    setKnockoutPenalties(stage, thirdId, 'away', 3);
    setKnockoutCards(stage, thirdId, 0, 'home', { yellow: 2 });
    assert.equal(getKnockoutBracket(stage).thirdPlace.winnerName, bracket.thirdPlace.home.name);
    const fairPlay = getKnockoutFairPlay(stage).find(row => row.name === bracket.thirdPlace.home.name);
    assert.equal(fairPlay.played, id.startsWith('men') ? 4 : 3);
    assert.equal(fairPlay.fairPlayPoints, fairPlay.played * 5 - 2);
    assert.equal(getKnockoutSummary(stage).total, id.startsWith('men') ? 12 : 4);
    const { svg } = buildKnockoutPoster(stage);
    assert.match(svg, /季军赛/); assert.doesNotMatch(svg, /冠军 ·|季军 ·/);
    assert.match(svg, /1\(4\)/); assert.match(svg, /1\(3\)/);
    assert.equal((svg.match(/class="champion-crown"/g) ?? []).length, 1);
  }
});

test('半决赛结果更改时同时清空受影响的决赛与季军赛，胜者不变则保留', () => {
  for (const id of ['men-freshman-cup', 'women-pku-cup']) {
    const stage = semifinalists(id); completeSemifinals(stage);
    const final = stage.rounds.at(-1).matches[0], semifinal = stage.rounds.at(-2).matches[0];
    score(stage, final.id, 2, 1); score(stage, stage.thirdPlace.id, 1, 1);
    setKnockoutPenalties(stage, stage.thirdPlace.id, 'home', 4);
    setKnockoutPenalties(stage, stage.thirdPlace.id, 'away', 3);
    setKnockoutCards(stage, stage.thirdPlace.id, 0, 'home', { yellow: 2 });
    assert.equal(setKnockoutScore(stage, semifinal.id, 0, 'home', 3).clearedMatches, 0);
    assert.equal(stage.thirdPlace.penalties.homeScore, 4);
    assert.equal(setKnockoutScore(stage, semifinal.id, 0, 'away', 9).clearedMatches, 2);
    assert.equal(final.legs[0].homeScore, null);
    assert.equal(stage.thirdPlace.legs[0].homeScore, null);
    assert.equal(stage.thirdPlace.penalties, undefined);
    assert.equal(stage.thirdPlace.legs[0].homeCards.yellow, 0);
    const bracket = getKnockoutBracket(stage);
    assert.equal(bracket.thirdPlace.home.name, bracket.rounds.at(-2).matches[0].home.name);
  }
});

test('皇冠仅出现于决赛冠军的内侧上角，左右镜像且季军不产生皇冠', () => {
  for (const id of ['men-freshman-cup', 'women-pku-cup']) for (const winner of ['home', 'away']) {
    const stage = semifinalists(id); completeSemifinals(stage);
    assert.doesNotMatch(buildKnockoutPoster(stage).svg, /class="champion-crown"/);
    score(stage, stage.thirdPlace.id, 0, 1);
    assert.doesNotMatch(buildKnockoutPoster(stage).svg, /class="champion-crown"/);
    const final = stage.rounds.at(-1).matches[0];
    score(stage, final.id, 1, 1);
    setKnockoutPenalties(stage, final.id, 'home', winner === 'home' ? 5 : 4);
    setKnockoutPenalties(stage, final.id, 'away', winner === 'away' ? 5 : 4);
    const { svg } = buildKnockoutPoster(stage);
    const crown = svg.match(/class="champion-crown" data-side="(home|away)" transform="translate\(([\d.]+) ([\d.]+)\) rotate\((-?[\d.]+)\)"/);
    assert.equal(crown[1], winner);
    const pill = svg.match(new RegExp(`<g data-match="${final.id}" data-side="${winner}"><rect x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)"`));
    const [,x,y,width] = pill.map(Number);
    assert.equal(Number(crown[2]), winner === 'home' ? x + width - 4 : x + 4);
    assert.equal(Number(crown[3]), y - 4);
    assert.equal(Number(crown[4]), winner === 'home' ? 24 : -24);
    assert.equal((svg.match(/class="champion-crown"/g) ?? []).length, 1);
    setKnockoutScore(stage, final.id, 0, 'home', '');
    assert.doesNotMatch(buildKnockoutPoster(stage).svg, /class="champion-crown"/);
  }
});

test('旧快照兼容补全季军赛，不改已有轮次，不因迁移产生内容差异，新赛季及重置独立', () => {
  const state = createInitialState();
  const extra = createCompetitionSeason(state.competitions[0], '2027-28');
  state.competitions[0].additionalSeasons = [extra];
  for (const competition of state.competitions) for (const season of [competition, ...(competition.additionalSeasons ?? [])]) delete season.knockout.thirdPlace;
  assert.equal(validSnapshot(state), true);
  const original = structuredClone(state), upgraded = migrateState(structuredClone(state));
  assert.equal(contentFingerprint(state), contentFingerprint(upgraded));
  for (const [i,competition] of upgraded.competitions.entries()) {
    assert.deepEqual(competition.knockout.rounds, original.competitions[i].knockout.rounds);
    assert.ok(competition.knockout.thirdPlace);
  }
  assert.equal(validSnapshot(upgraded), true);
  assert.notEqual(upgraded.competitions[0].knockout.thirdPlace, upgraded.competitions[0].additionalSeasons[0].knockout.thirdPlace);
  const season = upgraded.competitions[1];
  season.knockout = semifinalists(season.id); completeSemifinals(season.knockout);
  score(season.knockout, season.knockout.thirdPlace.id, 1, 0);
  assert.equal(resetCompetition(season).knockout.thirdPlace.legs[0].homeScore, null);
  assert.equal(season.knockout.thirdPlace.legs[0].homeScore, 1);
});

test('季军赛快照拒绝伪造来源、循环引用、非法比分和未确定的参赛球队', () => {
  for (const mutate of [
    third => { third.homeSource = { winner: 'men-r4-1' }; },
    third => { third.homeSource = { loser: 'men-third-place' }; },
    third => { third.id = 'men-final'; },
    third => { third.homeName = '伪造球队'; },
    third => { third.legs[0].homeScore = -1; },
    third => { third.legs[0].homeScore = 1; },
    third => { third.legs[0].homeCards.yellow = -1; },
  ]) {
    const state = createInitialState(); mutate(state.competitions[0].knockout.thirdPlace);
    assert.equal(validSnapshot(state), false);
  }
});
