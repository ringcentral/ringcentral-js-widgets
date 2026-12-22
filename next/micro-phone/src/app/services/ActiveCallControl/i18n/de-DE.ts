/* eslint-disable */
export default {
  muteConflictError:
    'Dieser Anruf wurde auf einem anderen Gerät stummgeschaltet. Heben Sie die Stummschaltung vor der Inbetriebnahme in dieser App auf.',
  unMuteConflictError:
    'Die Stummschaltung dieses Anrufs wurde auf einem anderen Gerät aufgehoben. Schalten Sie ihn vor der Inbetriebnahme in dieser App stumm.',
  recordError:
    'Sie können den Anruf gegenwärtig nicht aufzeichnen. Fehlercode: {errorCode}',
  recordErrorWithoutCode: 'Sie können den Anruf gegenwärtig nicht aufzeichnen.',
  pauseRecordError:
    'Wir konnten die Aufzeichnung des Anrufs leider nicht beenden. Versuchen Sie es später erneut.',
  holdConflictError:
    'Der Haltestatus dieses Anrufs wurde auf einem anderen Gerät aufgehoben. Halten Sie ihn vor der Inbetriebnahme in dieser App.',
  unHoldConflictError:
    'Dieser Anruf wurde auf einem anderen Gerät gehalten. Heben Sie den Haltestatus vor der Inbetriebnahme in dieser App auf.',
  generalError:
    'Unerwarteter Serverfehler. Versuchen Sie es später noch einmal.',
  replyCompleted: 'Sprachnachricht gesendet.',
  transferCompleted: 'Anruf weitergeleitet',
  toVoiceMailError:
    'Der Anruf konnte wegen eines internen Fehlers nicht an die Voicemail geleitet werden.',
  transferError:
    'Der Anruf kann nicht weitergeleitet werden. Versuchen Sie es später noch einmal.',
  forwardSuccess: 'Anruf weitergeleitet',
  forwardUnconfirmed:
    'Die Weiterleitung konnte nicht bestätigt werden. Überprüfen Sie den Anruf, bevor Sie es erneut versuchen.',
  somethingWentWrong: 'Ein Fehler ist aufgetreten. Versuchen Sie es erneut.',
  noOutboundCallWithoutDL:
    'Ihre Nebenstelle ist aktuell nicht dazu berechtigt, ausgehende Anrufe über den Browser zu tätigen. Wenden Sie sich bitte an Ihren Kontoadministrator, um ein Upgrade zu erhalten.',
  tooManyParticipants: 'Maximale Teilnehmerzahl ist erreicht.',
  callsMerged: 'Anrufe zusammengeführt',
  failWithoutStatusCode:
    'Leider ist auf unserer Seite ein Fehler aufgetreten. Sollte dieser Fehler weiterhin bestehen, melden Sie ihn an den {brandName}-Kundendienst.',
  replyEmptyError: 'Sie können leider keine leere Nachricht senden.',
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
