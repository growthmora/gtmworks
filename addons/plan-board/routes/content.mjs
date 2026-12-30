import { bodyOf, id, largestContent } from './requests.mjs';

// A Plan card's finished content and its reviewer's answers (#5555, store/content.mjs): a board's reviewer named, the
// pieces that wait for them, a card's content submitted, taken back, put on hold (#5556) and allowed again, and one submission answered.
/** @type {import('./requests.mjs').Route[]} */
export const contentRoutes=[
 ['PUT',new RegExp(`^/api/boards/${id}/content-reviewer$`,'i'),async(store,by,[board],request)=>[200,await store.setContentReviewer(by,board,await bodyOf(request))]],
 ['GET',new RegExp(`^/api/boards/${id}/content$`,'i'),async(store,by,[board])=>[200,await store.contentToAnswer(by,board)]],
 ['GET',new RegExp(`^/api/cards/${id}/content$`,'i'),async(store,by,[card])=>[200,await store.cardContent(by,card)]],
 ['POST',new RegExp(`^/api/cards/${id}/content$`,'i'),async(store,by,[card],request)=>{
  const made=await store.submitContent(by,card,await bodyOf(request,largestContent));
  return [made.repeated?200:201,made];
 }],
 ['DELETE',new RegExp(`^/api/cards/${id}/content$`,'i'),async(store,by,[card])=>[200,await store.takeBackContent(by,card)]],
 ['PUT',new RegExp(`^/api/cards/${id}/content/hold$`,'i'),async(store,by,[card],request)=>[200,await store.holdContent(by,card,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/cards/${id}/content/hold$`,'i'),async(store,by,[card])=>[200,await store.releaseContent(by,card)]],
 ['POST',new RegExp(`^/api/cards/${id}/content/allow$`,'i'),async(store,by,[card])=>[200,await store.allowContent(by,card)]],
 ['POST',new RegExp(`^/api/content/${id}/answer$`,'i'),async(store,by,[submission],request)=>[200,await store.answerContent(by,submission,await bodyOf(request))]],
];
