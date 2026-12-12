// The bounds of the member-load workload (#3080): the ramp of load levels it climbs, and the hard stop that ends a level
// on errors or runaway load before it goes on. Pure: the spec reads the host and passes what it read.

/** At most this many levels in one run, so a ramp cannot be made to run without end. */
export const maxLevels=6;

/**
 * The levels of a ramp, from words like "1,3,6": whole numbers of simultaneous Members, starting with one and climbing,
 * at most `members` (the Members the lane has who may write) and at most `maxLevels` of them.
 * @param {string} text @param {{members:number}} bounds
 */
export function ramp(text,{members}) {
 const parts=String(text).split(',').map(part=>part.trim());
 if(!parts.every(part=>/^\d+$/.test(part))) throw new Error(`a ramp is whole numbers of Members, comma separated: ${text}`);
 const levels=parts.map(Number);
 if(levels.length>maxLevels) throw new Error(`a ramp has at most ${maxLevels} levels: ${text}`);
 if(levels[0]!==1) throw new Error(`a ramp starts with 1 Member: ${text}`);
 if(levels.some((level,at)=>at>0&&level<=levels[at-1])) throw new Error(`a ramp climbs, each level above the one before: ${text}`);
 if(levels.at(-1)>members) throw new Error(`a ramp has at most ${members} Members, the ones the lane has who may write: ${text}`);
 return levels;
}

/**
 * Why the workload stops now, or null to go on: more errors than allowed, the host's 1-minute load average past the
 * limit chosen for the run (twice its cores when none is), less than a tenth of its memory free, or the level running
 * past its time.
 * @param {{errors:number,maxErrors:number,load:number,cores:number,maxLoad?:number,freeRatio:number,elapsedMs:number,limitMs:number}} read
 */
export function stopReason({errors,maxErrors,load,cores,maxLoad=2*cores,freeRatio,elapsedMs,limitMs}) {
 if(errors>maxErrors) return `${errors} errors, past the ${maxErrors} allowed`;
 if(load>maxLoad) return `load average ${load.toFixed(1)} on ${cores} cores, past ${maxLoad}`;
 if(freeRatio<0.1) return `memory ${Math.round(100*freeRatio)}% free, under 10%`;
 if(elapsedMs>limitMs) return `ran ${Math.round(elapsedMs/1000)} s, past the ${Math.round(limitMs/1000)} s allowed`;
 return null;
}
