import assert from 'node:assert/strict';
import test from 'node:test';
import { countsOf, defaultTiles, tileCharts } from '../addons/plan-board/public/tiles.mjs';
import { tileOf } from '../addons/plan-board/store/dashboard.mjs';
import { dayOf, groupings, groupsOf, movedDates, scales, stepped, windowOf } from '../addons/plan-board/public/timeline.mjs';

// #1388: the Timeline and Dashboard views' rules, as the page draws them and the store keeps them.
const day=(year,month,date)=>Date.UTC(year,month-1,date)/86400000;

test('a Timeline window is whole units of its scale around the day it is anchored on, from the week\'s first day (#1388)',()=>{
 // Wednesday 2027-03-10; weeks from Monday.
 const week=windowOf('week',day(2027,3,10),1);
 assert.equal(week.from,day(2027,3,1));
 assert.equal(week.to,day(2027,4,12));
 assert.deepEqual(week.columns.map(column=>column.from),[day(2027,3,1),day(2027,3,8),day(2027,3,15),day(2027,3,22),day(2027,3,29),day(2027,4,5)]);
 // Weeks from Saturday, as in Egypt.
 assert.equal(windowOf('week',day(2027,3,10),6).from,day(2027,2,27));
 assert.deepEqual(windowOf('day',day(2027,3,10),1).columns.slice(0,2).map(column=>column.from),[day(2027,3,9),day(2027,3,10)]);
 const month=windowOf('month',day(2027,3,10),1);
 assert.deepEqual([month.from,month.to],[day(2027,2,1),day(2027,8,1)]);
 const quarter=windowOf('quarter',day(2027,3,10),1);
 assert.deepEqual([quarter.from,quarter.columns[1].from,quarter.to],[day(2026,10,1),day(2027,1,1),day(2027,10,1)]);
 const year=windowOf('year',day(2027,3,10),1);
 assert.deepEqual([year.from,year.to],[day(2026,1,1),day(2029,1,1)]);
 // Previous and Next move a window by a unit of its scale: a day, a week, a month, a quarter, a year.
 assert.deepEqual(['day','week','month','quarter','year'].map(scale=>stepped(scale,day(2027,3,31),1)),[day(2027,4,1),day(2027,4,7),day(2027,4,30),day(2027,6,30),day(2028,3,31)]);
 assert.deepEqual([stepped('month',day(2027,3,31),-1),stepped('week',day(2027,3,31),-1)],[day(2027,2,28),day(2027,3,24)]);
 assert.equal(stepped('quarter',day(2027,5,31),-1),day(2027,2,28));
});

// A board as the page reads it, with the parts the views read: lists of cards, its labels and its members.
const card=(id,{start=null,due=null,members=[],labels=[],complete=false,name=id,mirrorOf=null}={})=>({id,name,start,due,members,labels,complete,mirrorOf});
const board={
 members:['p1','p2'],
 labels:[{id:'l1',name:'Reel',colour:'green'},{id:'l2',name:'',colour:'red'}],
 lists:[
  {id:'a',name:'Ideas',cards:[
   card('one',{start:'2027-03-02T09:00:00',due:'2027-03-04T17:00:00',members:['p1'],labels:['l1']}),
   card('two',{due:'2027-03-03T12:00:00',members:['p1','p2']}),
   card('three'),
   card('---'),
   card('mirror',{mirrorOf:'elsewhere'}),
  ]},
  {id:'b',name:'Doing',cards:[
   card('four',{start:'2027-03-05T08:00:00',labels:['l1','l2']}),
   card('five',{start:'2027-02-26T08:00:00',due:'2027-03-02T08:00:00'}),
   card('six'),
  ]},
 ],
};

test('a Timeline reads a time on the person\'s own calendar day, at five scales and four groupings in the order its controls offer them (#1388)',()=>{
 assert.equal(dayOf('2027-03-02T00:00:00'),day(2027,3,2));
 assert.equal(dayOf('2027-03-02T23:59:00'),day(2027,3,2));
 assert.deepEqual(Object.keys(scales),['day','week','month','quarter','year']);
 assert.deepEqual([...groupings],['list','member','label','none']);
 // Whichever the grouping, each card shown has a place: a bar or a wait in Not scheduled.
 const window=windowOf('week',day(2027,3,10),1);
 for(const grouping of groupings) {
  const placed=new Set(groupsOf(board,grouping,window).flatMap(group=>[...group.lanes.flat().map(bar=>bar.card.id),...group.unscheduled.map(one=>one.id)]));
  assert.deepEqual([...placed].sort(),['five','four','one','six','three','two'],grouping);
 }
});

test('a Timeline groups a board\'s cards by list, each scheduled card a bar from its start to its due day, and counts the cards with no date (#1388)',()=>{
 const window=windowOf('week',day(2027,3,10),1);
 const groups=groupsOf(board,'list',window);
 assert.deepEqual(groups.map(group=>[group.key,group.name,group.unscheduled.map(one=>one.id)]),[['a','Ideas',['three']],['b','Doing',['six']]]);
 // Bars that meet share no lane; a card with a due date alone is a day on it, one with a start alone a day on it.
 assert.deepEqual(groups[0].lanes.map(lane=>lane.map(bar=>[bar.card.id,bar.from,bar.to])),[[['one',day(2027,3,2),day(2027,3,5)]],[['two',day(2027,3,3),day(2027,3,4)]]]);
 assert.deepEqual(groups[1].lanes.map(lane=>lane.map(bar=>[bar.card.id,bar.from,bar.to])),[[['five',day(2027,2,26),day(2027,3,3)],['four',day(2027,3,5),day(2027,3,6)]]]);
 // A bar that starts before the window shows it is cut there.
 assert.deepEqual(groups[1].lanes[0].map(bar=>[bar.before,bar.after]),[[true,false],[false,false]]);
 // A separator and a mirror of another card are no work of this board's to schedule.
 assert.ok(!groups.flatMap(group=>[...group.lanes.flat().map(bar=>bar.card.id),...group.unscheduled.map(one=>one.id)]).some(id=>id==='---'||id==='mirror'));
});

test('a Timeline groups by member with No member, by label with No label, or in one group (#1388)',()=>{
 const window=windowOf('month',day(2027,3,10),1);
 const ids=groups=>groups.map(group=>[group.key,group.lanes.flat().map(bar=>bar.card.id).sort(),group.unscheduled.map(one=>one.id)]);
 assert.deepEqual(ids(groupsOf(board,'member',window)),[['p1',['one','two'],[]],['p2',['two'],[]],[null,['five','four'],['three','six']]]);
 assert.deepEqual(ids(groupsOf(board,'label',window)),[['l1',['four','one'],[]],['l2',['four'],[]],[null,['five','two'],['three','six']]]);
 assert.deepEqual(ids(groupsOf(board,'none',window)),[[null,['five','four','one','two'],['three','six']]]);
});

test('dragging a bar moves both its dates by whole days, and dragging an end moves that date alone, each at its time of day (#1388)',()=>{
 const local=iso=>new Date(iso).toISOString();
 const both={start:'2027-03-02T09:00:00',due:'2027-03-04T17:00:00'};
 assert.deepEqual(movedDates(both,'bar',3),{start:local('2027-03-05T09:00:00'),due:local('2027-03-07T17:00:00')});
 assert.deepEqual(movedDates(both,'start',-2),{start:local('2027-02-28T09:00:00'),due:both.due});
 assert.deepEqual(movedDates(both,'due',1),{start:both.start,due:local('2027-03-05T17:00:00')});
 // An end is not dragged past the other: the start stays on or before the due date.
 assert.deepEqual(movedDates(both,'start',5),{start:local('2027-03-04T09:00:00'),due:both.due});
 assert.deepEqual(movedDates(both,'due',-5),{start:both.start,due:local('2027-03-02T17:00:00')});
 // Its start on the due day, after the due's time, is the due's time.
 assert.deepEqual(movedDates({start:'2027-03-02T18:00:00',due:'2027-03-04T09:00:00'},'start',2),{start:local('2027-03-04T09:00:00'),due:'2027-03-04T09:00:00'});
 // A card with one date: the bar moves it; dragging the end it lacks gives it that date, at the start of the day or at noon.
 assert.deepEqual(movedDates({start:null,due:'2027-03-04T17:00:00'},'bar',-1),{start:null,due:local('2027-03-03T17:00:00')});
 assert.deepEqual(movedDates({start:null,due:'2027-03-04T17:00:00'},'start',-2),{start:local('2027-03-02T00:00:00'),due:'2027-03-04T17:00:00'});
 assert.deepEqual(movedDates({start:'2027-03-04T08:00:00',due:null},'due',2),{start:'2027-03-04T08:00:00',due:local('2027-03-06T12:00:00')});
 // A due date given on the start's own day is never before the start: noon, or the start's time when it is later.
 assert.deepEqual(movedDates({start:'2027-03-04T13:00:00',due:null},'due',-1),{start:'2027-03-04T13:00:00',due:local('2027-03-04T13:00:00')});
 // Moved across a change of clocks, a bar's start is never after its due date (CodeRabbit on #1871): in New York the
 // night of 14 March 2027 has no 02:30, which the day moved to makes 03:30.
 const zone=process.env.TZ;
 process.env.TZ='America/New_York';
 try {
  const moved=movedDates({start:'2027-03-15T02:30:00',due:'2027-03-15T03:10:00'},'bar',-1);
  assert.equal(moved.due,new Date('2027-03-14T03:10:00').toISOString());
  assert.ok(Date.parse(moved.start)<=Date.parse(moved.due),JSON.stringify(moved));
 } finally { if(zone===undefined) delete process.env.TZ; else process.env.TZ=zone; }
 assert.deepEqual(movedDates(both,'bar',0),both);
});

test('a board\'s Dashboard starts with four tiles: cards per list, per due date, per member and per label (#1388)',()=>{
 assert.deepEqual(defaultTiles.map(tile=>[tile.data,tile.chart]),[['list','bar'],['due','bar'],['member','bar'],['label','bar']]);
 assert.equal(new Set(defaultTiles.map(tile=>tile.id)).size,4);
});

test('a tile counts the board\'s cards per list, per due date, per member with Unassigned and per label (#1388)',()=>{
 const now=Date.parse('2027-03-03T10:00:00Z');
 const dated={lists:[{id:'a',name:'Ideas',cards:[
  card('done',{due:'2027-03-01T10:00:00Z',complete:true}),
  card('late',{due:'2027-03-02T10:00:00Z'}),
  card('soon',{due:'2027-03-03T20:00:00Z'}),
  card('later',{due:'2027-03-09T10:00:00Z'}),
  card('ticked',{complete:true}),
  card('none'),
 ]},{id:'b',name:'Empty',cards:[]}],members:[],labels:[]};
 const pairs=counts=>counts.map(one=>[one.key,one.count]);
 assert.deepEqual(pairs(countsOf(board,'list',now)),[['a',3],['b',3]]);
 assert.deepEqual(pairs(countsOf(dated,'list',now)),[['a',6],['b',0]]);
 assert.deepEqual(pairs(countsOf(dated,'due',now)),[['complete',2],['soon',1],['later',1],['overdue',1],['none',1]]);
 assert.deepEqual(pairs(countsOf(board,'member',now)),[['p1',2],['p2',1],[null,4]]);
 assert.deepEqual(pairs(countsOf(board,'label',now)),[['l1',2],['l2',1]]);
});

test('a tile is made or changed with what it counts and its chart alone, and anything else is refused (#1388)',()=>{
 assert.deepEqual(tileOf({data:'label',chart:'pie'}),{data:'label',chart:'pie'});
 assert.deepEqual(tileOf({chart:'bar'},true),{chart:'bar'});
 assert.deepEqual(tileOf({data:'due'},true),{data:'due'});
 assert.deepEqual(tileOf({data:'list',chart:'line'}),{data:'list',chart:'line'});
 assert.deepEqual(tileOf({chart:'line'},true),{chart:'line'});
 assert.deepEqual([...tileCharts],['bar','pie','line']);
 for(const [refused,partly] of [[{data:'label'},false],[{chart:'pie'},false],[{},true],[{data:'card',chart:'bar'},false],[{data:'list',chart:'area'},false],[{data:'list',chart:'Line'},false],[{chart:'scatter'},true],
  [{data:'list',chart:'bar',filter:'x'},false],[null,false],[[],true],[{data:'list',chart:'bar',id:'x'},true]]) {
  assert.throws(()=>tileOf(refused,partly),{status:400,reason:'tileInvalid'},JSON.stringify(refused));
 }
});

test('a bar whose name is written after it keeps room for it: no bar starts in its lane until that room is passed (#1388)',()=>{
 const window=windowOf('week',day(2027,3,10),1);
 const short={lists:[{id:'a',name:'A',cards:[card('x',{due:'2027-03-02T12:00:00'}),card('y',{due:'2027-03-04T12:00:00'}),card('z',{start:'2027-03-10T12:00:00',due:'2027-03-20T12:00:00'})]}]};
 assert.deepEqual(groupsOf(short,'list',window).map(group=>group.lanes.map(lane=>lane.map(bar=>bar.card.id))),[[['x','y','z']]]);
 assert.deepEqual(groupsOf(short,'list',window,bar=>bar.to+4)[0].lanes.map(lane=>lane.map(bar=>bar.card.id)),[['x','z'],['y']]);
 // A bar that holds its own name keeps none, so the next one stands beside it.
 assert.deepEqual(groupsOf(short,'list',window,bar=>bar.to+(bar.card.id==='y'?4:0))[0].lanes.map(lane=>lane.map(bar=>bar.card.id)),[['x','y','z']]);
});
