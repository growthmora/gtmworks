'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';
import { settingsHref } from '@/lib/settings-sections.mjs';
import type { RunCause } from '@/lib/run-cause.mjs';
import { useAdministrator, useCompanySlug } from './apps-sheet-open';
import './run-cause.css';

/** Why a Task's or a Routine's run failed, in the interface's words (lib/run-cause.mjs, #4908, #5382). */
export const causeKey:Record<RunCause,string>={limit:'causeLimit',credit:'causeCredit',signIn:'causeSignIn',model:'causeModel',noModel:'causeNoModel',provider:'causeProvider',
 time:'causeTime',worker:'causeWorker',gaveUp:'causeGaveUp',unknown:'causeUnknown'};
// A Routine has no Worker log to point at.
export const routineCauseKey:Record<RunCause,string>={...causeKey,unknown:'causeRoutineUnknown'};
// Where each cause of the Company's model account is put right: what a Conversation says of the same one (app/model-line.tsx).
const fixes:{[cause in RunCause]?:[link:string,ask:string]}={limit:['modelNoAccessFix','modelRefusedAskOwner'],credit:['modelRefusedFix','modelRefusedAskOwner'],signIn:['modelRefusedFix','modelRefusedAskOwner'],
 model:['modelRefusedFix','modelRefusedAskOwner'],provider:['modelRefusedFix','modelRefusedAskOwner'],noModel:['noModelConnect','noModelAskOwner']};

/** The way to where a cause is put right, after its words (#5382): the link to Providers for an Administrator, whom to ask for
 * anybody else, and nothing for a cause no provider has a part in. */
export function CauseFix({cause}:{cause:RunCause}) {
 const {t}=useI18n(); const admin=useAdministrator(); const slug=useCompanySlug();
 const fix=fixes[cause]; if(!fix) return null;
 return admin&&slug?<> <Link className="cause-fix" href={settingsHref(slug,'models')}>{t(fix[0])}</Link></>:<> {t(fix[1])}</>;
}
