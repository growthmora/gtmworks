#!/bin/bash
# The demo Company with ten more Agents, sixteen with Lead: lab/measure/team.sh <repository>, after up.sh
set -euo pipefail
cd "$1"; made=scripts/demo-seed-team.mjs; trap 'rm -f "$made"' EXIT
node - "$made" <<'JS'
const { readFileSync, writeFileSync }=require('node:fs');
const more=[['Social Planner','Plans the month on Instagram, TikTok and Facebook and keeps the posting times.'],['Community Host','Answers comments and messages, and collects what people ask for.'],
 ['Newsletter Editor','Keeps the weekly letter: its plan, its drafts and its numbers.'],['Video Producer','Writes reel scripts and cut lists, and briefs the shoot day.'],['Partnerships Scout','Finds cafés, creators and shops to work with, and drafts the first message.'],
 ['Market Researcher','Reads competitors, prices and reviews, and says what changed this week.'],['Arabic Copywriter','يكتب الكابشنز والرسائل بالعربي بنبرة دافئة وبسيطة.'],['Web Editor','Keeps the shop pages right: names, prices, photos and links.'],
 ['Data Reporter','Turns the numbers of ads, shop and email into one page a week.'],['Event Planner','Plans tastings and pop-ups: the place, the list, the day itself.']]
 .map(([name,about],at)=>({key:`more${at}`,id:`c0a1eaf0-0000-4000-8000-0000000001${String(at).padStart(2,'0')}`,name,about,soul:`You are ${name}, a marketing Agent at Copperleaf Coffee. ${about}`}));
const seed=readFileSync('scripts/demo-seed.mjs','utf8'), at='const agents = [';
if(seed.split(at).length!==2) throw new Error('demo-seed.mjs has changed: no single list of Agents.');
writeFileSync(process.argv[2],seed.replace(at,`${at}\n${more.map(one=>JSON.stringify(one)).join(',\n')},`).replace("resolve('scripts/demo-seed.mjs')",`resolve('${process.argv[2]}')`));
JS
node "$made" | tail -2
