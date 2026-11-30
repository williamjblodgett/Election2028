/** Real commands, fixed initialization seeds, no poll/stat injections or forced wins. */
require('./load-game.cjs');
const fs=require('node:fs'),path=require('node:path');
const E=GameEngine;
const strategies=['field','advertising','coalition','balanced'];
const zero=()=>({viral:0,donors:0,press:0,authenticity:0,policy:0,base:0,suburban:0});
function debate() {
  const gs=E.state,primaryMode=gs.phase==='primary';
  const rival=primaryMode?gs.primary.rivals.filter(r=>!r.droppedOut).sort((a,b)=>b.support-a.support)[0]:gs.opponentCandidate;
  const ctx={questions:EventSystem.DebateSystem.generateDebateQuestions(5),idx:0,answered:false,playerScores:zero(),opponentScores:zero(),questionWins:{player:0,opponent:0,tie:0},primaryMode,debateOpponent:rival||gs.opponentCandidate,opponentStrategy:gs.playerParty==='democrat'?'republican_moderate':'democrat_moderate'};
  for(;ctx.idx<ctx.questions.length;ctx.idx++) {
    ctx.answered=false;
    const q=ctx.questions[ctx.idx];
    const scores=q.responses.map((r,i)=>({i,score:Object.values(r.effects).reduce((a,b)=>a+b,0)+(q.issueKey&&r.stance!==undefined?(Math.abs((gs.platform[q.issueKey]||0)-r.stance)<=1?3:-4):0)}));
    DebateRound.answer(ctx,scores.sort((a,b)=>b.score-a.score)[0].i);
  }
  DebateRound.complete(ctx);
}
function run(seed,party,difficulty,strategy,index=0) {
  const democrats=CandidateData.democrats;
  const republicans=CandidateData.republicans;
  const democrat=democrats[index%democrats.length];
  const republican=republicans[(index*7+3+Math.floor(index/democrats.length)*5)%republicans.length];
  const player=party==='democrat'?democrat:republican;
  const opponent=party==='democrat'?republican:democrat;
  const gs=E.initGame(player,opponent,'campaign',difficulty,seed);
  E.assignRunningMates(VPData.chooseRunningMate(gs.playerCandidate),VPData.chooseRunningMate(gs.opponentCandidate));
  // Same eight-point setup available to every UI player.
  CampaignFinance.post(3000000,'party_launch_support');gs.campaign.enthusiasm+=10;gs.campaign.baseTurnout+=6;
  gs.campaign.mediaScore+=8;gs.campaign.groundGame+=10;gs.campaign.surrogateStrength+=10;gs.campaign.onlineInfluence+=8;
  CampaignDepth.generatePolls(gs);
  let ending=null;
  while(gs.week<=gs.totalWeeks) {
    const arc=NarrativeDirector.next(gs);if(arc && arc.phase!=='presidency') NarrativeDirector.resolve(arc,0);
    if(gs.week===2) E.activateSecurityDetail();
    if(gs.week===20 && !gs.conventionDone) E.processConvention();
    const ranked=StateData.map(s=>({s,p:CampaignDepth.getPoll(s.id)})).filter(x=>x.p).sort((a,b)=>b.s.electoralVotes/(2+Math.abs(b.p.margin))-a.s.electoralVotes/(2+Math.abs(a.p.margin)));
    const cmd=(type,p)=>GameCommands.execute(type,p);
    // Every credible national campaign needs some local infrastructure.
    // Field-led campaigns add several offices during the general election.
    if (gs.phase === 'general' && gs.week === 17 && gs.finances.cashOnHand >= 1800000) {
      CampaignDepth.openOffice(ranked[0].s.id);
    }
    if(gs.finances.cashOnHand<900000) cmd('activity',{activity:'fundraisingBlitz'});
    else {
      if(gs.week===1) cmd('candidateMove');
      if(gs.phase==='primary') {
        // A competent primary campaign still builds a general-election strategy.
        cmd('activity',{activity:'rally'});cmd('coalition',{coalition:gs.playerParty==='democrat'?'labor':'rural'});cmd('activity',{activity:'townhall'});
      } else if(strategy==='field') {
        if(gs.week>=GameConstants.EARLY_VOTE.START_WEEK) cmd('activity',{activity:'gotv'});
        cmd('visit',{stateId:ranked[0].s.id});
        cmd('activity',{activity:'fieldOffice'});
        cmd('activity',{activity:'surrogateDeployment'});
        if(gs.week%6===0 && gs.finances.cashOnHand>3500000) CampaignDepth.openOffice(ranked[0].s.id);
      } else if(strategy==='advertising') {
        if(gs.week>=GameConstants.EARLY_VOTE.START_WEEK) cmd('activity',{activity:'gotv'});
        cmd('activity',{activity:'rally'});cmd('activity',{activity:'townhall'});cmd('activity',{activity:gs.week%3===0?'debatePrep':'podcast'});
      } else if(strategy==='coalition') {
        if(gs.week>=GameConstants.EARLY_VOTE.START_WEEK) cmd('activity',{activity:'gotv'});
        for(const id of (gs.playerParty==='democrat'?['labor','suburban','women']:['rural','suburban','veterans'])) cmd('coalition',{coalition:id});
      } else {
        if(gs.week>=GameConstants.EARLY_VOTE.START_WEEK) cmd('activity',{activity:'gotv'});
        cmd('visit',{stateId:ranked[0].s.id});cmd('activity',{activity:'townhall'});cmd('coalition',{coalition:gs.week%2?'suburban':'youth'});
      }
    }
    const closing = gs.week >= GameConstants.EARLY_VOTE.START_WEEK;
    const cap = strategy === 'field' ? 1350000 : strategy === 'advertising' ? (closing ? 4800000 : 4000000) : 2000000;
    const reserve = strategy === 'field' ? 3600000 : (closing ? 1400000 : 2200000);
    const fraction = strategy === 'advertising' ? .6 : strategy === 'field' ? .2 : .25;
    const budget = Math.max(0, Math.min(cap, (gs.finances.cashOnHand - reserve) * fraction));
    const buy=Math.floor(budget/3/50000)*50000;
    if(buy>=50000) for(const x of E.getAdTargetRecommendations('tv').slice(0,3)) cmd('ad',{stateId:x.state.id,channel:'tv',tone:'contrast',amount:buy});
    const winPath=E.calculateElectoralMap().playerEV;
    const posture=gs.phase==='general' && (strategy==='advertising' && gs.week%3===0 || strategy==='balanced' && winPath<245)
      ? 'contrast' : 'positive';
    const result=E.processWeek({strategy:posture});
    for(const evt of result.events) {
      const choices=evt.choices.map((c,i)=>({i,score:Object.values(c.effects||{}).reduce((a,b)=>a+b,0)-(c.riskLevel==='desperate'?10:0)}));
      E.applyEventChoice(evt.id,choices.sort((a,b)=>b.score-a.score)[0].i,result.events);
    }
    if(result.gameOver==='lostNomination'||result.gameOver==='assassinated') {ending=result.gameOver;break;}
    if(result.isDebateWeek) debate();
  }
  const result=ending?null:E.calculateElectionResult();
  if(gs.finances.cashOnHand<0 || (gs.commandState?.used||0)>3 || (gs.aiCampaign?.commandState?.used||0)>3) throw Error('Command invariant failed');
  if(Math.abs(gs.finances.totalRaised-gs.finances.totalSpent-gs.finances.cashOnHand)>1) throw Error('Cash reconciliation failed');
  return {seed,party,difficulty,strategy,candidate:gs.playerCandidate.id,opponent:gs.opponentCandidate.id,winner:ending?'opponent':result.winner,ending:ending||'election',ev:result?.playerEV||0,endingCash:gs.finances.cashOnHand,primaryDelegates:gs.primary.playerDelegates};
}
if(require.main===module) {
  const samples=Number(process.env.BALANCE_SAMPLES||64),runs=[];
  const firstSeed=Number(process.env.ELECTION_BALANCE_FIRST_SEED||740001);
  for(const difficulty of ['arcade','realistic']) for(const party of ['democrat','republican']) for(const strategy of strategies) {
    for(let i=0;i<samples;i++) runs.push(run(firstSeed+i,party,difficulty,strategy,i));
    const subset=runs.filter(r=>r.difficulty===difficulty&&r.party===party&&r.strategy===strategy);
    console.log(`${difficulty} ${party} ${strategy}: ${subset.filter(r=>r.winner==='player').length}/${samples}`);
  }
  const groups=['arcade','realistic'].map(difficulty=>{
    const subset=runs.filter(r=>r.difficulty===difficulty),winRate=subset.filter(r=>r.winner==='player').length/subset.length*100;
    const rates=strategies.map(strategy=>{const set=subset.filter(r=>r.strategy===strategy);return {strategy,winRate:set.filter(r=>r.winner==='player').length/set.length*100};});
    const spread=Math.max(...rates.map(x=>x.winRate))-Math.min(...rates.map(x=>x.winRate));
    // The mirrored protocol changes both the player side and the campaign plan.
    // Gate overall difficulty, side parity, and each plan's viability separately.
    const target = difficulty === 'arcade' ? [65, 85] : [40, 60];
    const styleTarget = difficulty === 'arcade' ? [65, 90] : [40, 70];
    const sideRates = ['democrat', 'republican'].map(party => {
      const cohort = subset.filter(run => run.party === party);
      return cohort.filter(run => run.winner === 'player').length / cohort.length * 100;
    });
    const partyGap = Math.abs(sideRates[0] - sideRates[1]);
    const passed = winRate >= target[0] && winRate <= target[1] && partyGap <= 15 && spread <= 20 &&
      rates.every(style => style.winRate >= styleTarget[0] && style.winRate <= styleTarget[1]);
    return { difficulty, winRate, strategies: rates, spread, partyGap, target, styleTarget, passed };
  });
  const partyResults = ['arcade','realistic'].flatMap(difficulty => ['democrat','republican'].map(party => {
    const subset = runs.filter(run => run.party===party && run.difficulty===difficulty);
    const wins = subset.filter(run => run.winner==='player').length;
    return {
      party, difficulty, runs: subset.length, wins, winRate: wins/subset.length*100,
      primaryLosses: subset.filter(run => run.ending==='lostNomination').length,
      averageRemainingCash: Math.round(subset.reduce((sum,run) => sum+run.endingCash,0)/subset.length)
    };
  }));
  const report={generated:new Date().toISOString(),firstSeed,runs:runs.length,method:'Mirrored candidate matchups under paired seeds; rotating opponents across seed cohorts; four legal command strategies; eight setup points; primary losses count; actual event and debate resolution; no forced winners.',groups,partyResults,details:runs};
  const output = process.env.ELECTION_BALANCE_OUTPUT || path.join(__dirname,'../test-results/balance.json');
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.writeFileSync(output,JSON.stringify(report,null,2));
  console.log(JSON.stringify(groups,null,2));
  console.table(partyResults);
  if(samples>=64&&!groups.every(g=>g.passed)) process.exitCode=1;
}
module.exports={run,debate};
