# Flowtime

A focus timer for the Flowtime technique: work until focus naturally breaks, then rest in proportion to the time worked.

## Language

**Focus**:
One unbroken stretch of work, from the moment it starts to the moment it ends.
_Avoid_: Focus session, work session, timer (the timer is the screen, not the stretch of work)

**Break**:
The rest a Focus earns, sized in proportion to that Focus.
_Avoid_: Rest, pause

**Session**:
One Focus together with the Break it earned, whether or not the Break is taken. It is saved from the moment the Focus starts, and a signed-in account shows it on every device; one runs at a time. History is a list of Sessions.
_Avoid_: Cycle, entry, record

**Intention**:
What the person means to work on in a Focus, written optionally at the start or during it.
_Avoid_: Task name, goal

**Note**:
What the person writes about a Focus after it ends.

**Alert**:
A message Flowtime sends to a device. There are two: one when a Break ends, and the Check-in. A test Alert, sent from Settings on request, checks that they arrive. Push is how an Alert is delivered, not another name for it.
_Avoid_: Notification, reminder

**Check-in**:
The single question the app asks during a long Focus: "Still focusing?"
_Avoid_: Reminder, nudge

**Forgotten Focus**:
A Focus whose Check-in went unanswered, so its true end is unknown until the person says.
_Avoid_: Stale session, abandoned session

**Correction**:
How the person settles a Forgotten Focus: keeping it all, trimming it to a chosen end time, or discarding it. Changing a past Session in History is an edit, not a Correction.
_Avoid_: Recovery

**Record** (in code only):
What History sync sends and the server holds: one Session, one tag or the settings, as its fields with each field's edit time. Never a name for a Session, and never in the interface.
