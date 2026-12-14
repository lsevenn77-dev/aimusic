export const inquiryTypes = {
  general:'일반 이용 문의', billing:'결제 및 환불·구독 해지', account:'개인정보 및 계정 삭제',
  rights:'콘텐츠 신고 및 권리 침해', technical:'오류 및 기술 문제', payout:'정산 관련 문의'
};
export const inquiryFormTypes={general:'서비스 이용',technical:'오류 및 버그',billing:'결제 및 환불',account:'계정 및 로그인',payout:'정산 및 수익',suggestion:'건의 및 개선 제안',other:'기타'};
export const inquiryLabels={...inquiryTypes,...inquiryFormTypes};
export const inquiryDisplayStates={open:'답변 대기',followup:'답변 대기',waiting:'검토 중',answered:'답변 완료',closed:'답변 완료'};
export const inquiryStates = {open:'접수',answered:'답변 완료',waiting:'추가 자료 요청',followup:'추가 문의',closed:'종결'};
export const reportReasons = {
  low_quality:'음질 문제', playback:'재생 및 파일 오류', metadata:'가사·콘텐츠 정보 오류',
  abuse:'욕설·괴롭힘·혐오 표현', sexual:'선정적이거나 부적절한 콘텐츠', copyright:'저작권 및 기타 권리 침해',
  privacy:'사칭 및 개인정보 침해', spam:'광고·스팸·부정행위', other:'기타'
};
export const noticeText = {
  inquiry_received:['문의가 접수되었습니다.','문의하신 내용을 확인한 후 답변을 안내해 드리겠습니다.'],
  inquiry_answered:['1:1 문의 답변이 등록되었습니다.','문의하신 내용에 대한 답변이 등록되었습니다. 내 문의 내역에서 확인해 주세요.'],
  inquiry_submitted:['새 1:1 문의가 등록되었습니다.','어드민 문의 관리에서 확인해 주세요.'],
  inquiry_followup:['1:1 추가 문의가 등록되었습니다.','어드민 문의 관리에서 확인해 주세요.'],
  report_received:['신고가 접수되었습니다.','운영자가 신고 내용을 검토합니다.'],
  report_resolved:['신고 처리가 완료되었습니다.',''],
  report_action:['운영자의 안내가 도착했습니다.','처리 사유 및 이의제기 방법을 확인해 주세요.']
};
export const targetTypes={video:'영상 더빙',original:'제작곡',solo_cover:'솔로 커버',duet_cover:'듀엣 커버',duet_wait:'듀엣 참여 대기',dub_script:'더빙 대본',dub_final:'더빙 완성작',dub_legacy:'기존 더빙 권리 신고',comment:'댓글·답글',member:'회원',artist:'AI 아티스트',artist_photo:'아티스트 갤러리',profile_photo:'회원 갤러리',playlist:'공개 플레이리스트',fan_post:'팬 게시물·답글',crew_notice:'크루 공지',crew:'크루',dm:'개인 메시지',room:'토킹룸·노래방',room_member:'방 참여자',crew_message:'크루 채팅',room_chat:'실시간 채팅'};
export const musicKinds=['original','solo_cover','duet_cover','duet_wait'];
export const moderationOptions={dismissed:'기각',advice:'개선 권고',revision:'수정 요청',warning:'경고',removed:'공개 제한',restored:'제한 해제',upheld:'이의제기 기각 · 제한 유지'};
export const loungeReportReasons={abuse:'욕설 및 비방',attack:'인신공격',hate:'혐오 및 차별',privacy:'개인정보 노출',spam:'광고 및 도배',sexual:'음란 및 부적절한 콘텐츠',copyright:'저작권 침해',fraud:'사기 및 피싱',other:'기타'};
export const reasonsForKind=kind=>kind==='lounge_post'||kind==='lounge_comment'?loungeReportReasons:reportReasons;
Object.assign(targetTypes,{lounge_post:'라운지 게시글',lounge_comment:'라운지 댓글'});
export function reasonsFor(kind){
 if(kind==='lounge_post'||kind==='lounge_comment')return Object.keys(loungeReportReasons);
 const audio=kind==='track'||musicKinds.includes(kind)||kind==='dub_final'||kind==='video';
 return Object.keys(reportReasons).filter(reason=>reason==='low_quality'||reason==='playback'?audio:
   reason==='metadata'?audio||kind==='dub_script':true);
}
