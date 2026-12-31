/* eslint-disable */
export default {
  muteConflictError:
    'この通話は他のデバイスでミュートされていました。通話をミュート解除してから、このアプリで操作してください。',
  unMuteConflictError:
    'この通話は他のデバイスでミュートが解除されていました。通話をミュートしてから、このアプリで操作してください。',
  recordError: '現在、通話を録音できません。エラーコード：{errorCode}',
  recordErrorWithoutCode: '現在、通話を録音できません。',
  pauseRecordError:
    '申し訳ありません。通話の録音を停止できませんでした。後ほど再試行してください。',
  holdConflictError:
    'この通話は他のデバイスで保留が解除されています。通話を保留に設定してから、このアプリで操作してください。',
  unHoldConflictError:
    'この通話は他のデバイスで保留に設定されていました。通話の保留を解除してから、このアプリで操作してください。',
  generalError:
    '予期しないサーバエラーが発生しました。後でもう一度やり直してください。',
  replyCompleted: 'ボイスメッセージが送信されました。',
  transferCompleted: '通話が転送されました',
  toVoiceMailError: '内部エラーにより、通話をボイスメールへ送信できません',
  transferError: '通話を転送できません。後でもう一度やり直してください。',
  forwardSuccess: '通話が転送されました',
  forwardUnconfirmed:
    '転送を確認できませんでした。通話の状態を確認してから、もう一度お試しください。',
  somethingWentWrong: '問題が発生しました。もう一度やり直してください。',
  noOutboundCallWithoutDL:
    'お使いの内線では現在、ブラウザーを使用した通話発信が許可されていません。アップグレードについてアカウント担当者にお問い合わせください。',
  tooManyParticipants: '参加者数の上限に達しています。',
  callsMerged: '通話がマージされました',
  failWithoutStatusCode:
    '申し訳ありません。こちら側で問題が発生しました。エラーが解決しない場合は、このエラーを{brandName}サポートに報告してください。',
  replyEmptyError: '申し訳ありません。空のメッセージは送信できません。',
} as const;

// @key: @#@"muteConflictError"@#@ @source: @#@"This call had been muted on other device. Please unmute the call before you control in this App."@#@
// @key: @#@"unMuteConflictError"@#@ @source: @#@"This call had been unmuted on other device. Please mute the call before you control in this App."@#@
// @key: @#@"recordError"@#@ @source: @#@"You cannot record the call at the moment. Error code: {errorCode}"@#@
// @key: @#@"recordErrorWithoutCode"@#@ @source: @#@"You cannot record the call at the moment."@#@
// @key: @#@"pauseRecordError"@#@ @source: @#@"Sorry, we weren't able to stop recording the call. Try again later."@#@
// @key: @#@"holdConflictError"@#@ @source: @#@"This call had been unheld on other device. Please hold the call before you control in this App."@#@
// @key: @#@"unHoldConflictError"@#@ @source: @#@"This call had been held on other device. Please unhold the call before you control in this App."@#@
// @key: @#@"generalError"@#@ @source: @#@"Unexpected server error. Please try again later."@#@
// @key: @#@"replyCompleted"@#@ @source: @#@"Voice message sent."@#@
// @key: @#@"transferCompleted"@#@ @source: @#@"Call transferred"@#@
// @key: @#@"toVoiceMailError"@#@ @source: @#@"Cannot send call to voicemail due to internal error"@#@
// @key: @#@"transferError"@#@ @source: @#@"Cannot transfer the call. Please try again later."@#@
// @key: @#@"forwardSuccess"@#@ @source: @#@"Call forwarded"@#@
// @key: @#@"forwardUnconfirmed"@#@ @source: @#@"Could not confirm forwarding. Check the call before trying again."@#@
// @key: @#@"somethingWentWrong"@#@ @source: @#@"Something went wrong. Please try again."@#@
// @key: @#@"noOutboundCallWithoutDL"@#@ @source: @#@"Your extension is not allowed to make outbound calls with browser currently, please contact your account representative for an upgrade."@#@
// @key: @#@"tooManyParticipants"@#@ @source: @#@"Maximum number of participants is reached."@#@
// @key: @#@"callsMerged"@#@ @source: @#@"Calls merged"@#@
// @key: @#@"failWithoutStatusCode"@#@ @source: @#@"Sorry, something went wrong on our end. If the error persists, report this error to {brandName} support."@#@
// @key: @#@"replyEmptyError"@#@ @source: @#@"Sorry, you cannot send an empty message."@#@
