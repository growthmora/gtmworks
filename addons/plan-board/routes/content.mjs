import { bodyOf, id, largestAnswer, largestContent } from './requests.mjs';

// A Plan card's finished content and its reviewer's answers (#5555, store/content.mjs): a board's reviewer named, the
// pieces that wait for them, a channel of a card's Content section added, changed or taken away (#5840), a card's content submitted, taken back, put on hold (#5556) and allowed again, and one submission answered; and a
// board's own reasons for an answer (#5838, store/content-reasons.mjs), each change naming in its body the one reason it is about.
/** @type {import('./requests.mjs').Route[]} */
export const contentRoutes=[
 ['PUT',new RegExp(`^/api/boards/${id}/content-reviewer$`,'i'),async(store,by,[board],request)=>[200,await store.setContentReviewer(by,board,await bodyOf(request))]],
 ['GET',new RegExp(`^/api/boards/${id}/content$`,'i'),async(store,by,[board])=>[200,await store.contentToAnswer(by,board)]],
 ['GET',new RegExp(`^/api/boards/${id}/content-reasons$`,'i'),async(store,by,[board])=>[200,await store.contentReasons(by,board)]],
 ['POST',new RegExp(`^/api/boards/${id}/content-reasons$`,'i'),async(store,by,[board],request)=>[201,await store.addContentReason(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/boards/${id}/content-reasons$`,'i'),async(store,by,[board],request)=>[200,await store.changeContentReason(by,board,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}/content-reasons$`,'i'),async(store,by,[board],request)=>[200,await store.removeContentReason(by,board,await bodyOf(request))]],
 ['GET',new RegExp(`^/api/cards/${id}/content$`,'i'),async(store,by,[card])=>[200,await store.cardContent(by,card)]],
 ['POST',new RegExp(`^/api/cards/${id}/content$`,'i'),async(store,by,[card],request)=>{
  const made=await store.submitContent(by,card,await bodyOf(request,largestContent));
  return [made.repeated?200:201,made];
 }],
 ['POST',new RegExp(`^/api/cards/${id}/content/channels$`,'i'),async(store,by,[card],request)=>[201,await store.addChannel(by,card,await bodyOf(request,largestContent))]],
 ['PATCH',new RegExp(`^/api/cards/${id}/content/channels/${id}$`,'i'),async(store,by,[card,channel],request)=>[200,await store.changeChannel(by,card,channel,await bodyOf(request,largestContent))]],
 ['DELETE',new RegExp(`^/api/cards/${id}/content$`,'i'),async(store,by,[card])=>[200,await store.takeBackContent(by,card)]],
 ['PUT',new RegExp(`^/api/cards/${id}/content/hold$`,'i'),async(store,by,[card],request)=>[200,await store.holdContent(by,card,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/cards/${id}/content/hold$`,'i'),async(store,by,[card])=>[200,await store.releaseContent(by,card)]],
 ['POST',new RegExp(`^/api/cards/${id}/content/allow$`,'i'),async(store,by,[card])=>[200,await store.allowContent(by,card)]],
 ['POST',new RegExp(`^/api/content/${id}/answer$`,'i'),async(store,by,[submission],request)=>[200,await store.answerContent(by,submission,await bodyOf(request,largestAnswer))]],
];
