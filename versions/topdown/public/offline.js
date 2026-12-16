// Offline conversations: used whenever the Claude AI isn't available (no API key, server down, etc.).
// Each character reads what you type, works out what you mean (greeting, joke, question about escape,
// a bribe, a threat...), and answers in character. Replies use the same shape as the AI's, so trust,
// suspicion, memories, reveals and items all work exactly the same way.
'use strict';

const OFFLINE = (() => {
  // ---------- understanding the player ----------
  const INTENTS = [
    ['bye', /\b(bye|goodbye|see (you|ya)|later|gotta go|leave you|that'?s all|nevermind|never mind)\b/],
    ['threat', /\b(kill|hurt|beat|stab|punch|smash|shut up|idiot|stupid|moron|loser|hate you|f+u+c*k|shit|bitch|bastard|old man.*(useless|pathetic)|useless|pathetic|threat|or else|back off)\b/],
    ['offer_cigs', /\b(cig|cigs|cigarette|cigarettes|smokes?|pack)\b.*|\b(offer|give|trade|pay|bribe)\b/],
    ['show_file', /\b(release|paper|page|document|file|authori[sz]ation|show (you|him)|look at this|evidence|proof)\b/],
    ['framed', /\b(innocent|framed|didn'?t do|set up|wrong(ly)?|not guilty|shouldn'?t be here|don'?t belong|mistake)\b/],
    ['ask_escape', /\b(escape|get out|break out|way out|gotten out|out of here|tunnel|drain|fence|wall|exit|bust out|leave this place|freedom)\b/],
    ['ask_map', /\b(map|sketch|draw|tunnels?)\b/],
    ['ask_keycard', /\b(keycard|key card|card|key|get me something|get me|hook me up|can you get)\b/],
    ['ask_laundry', /\b(laundry|behind (that|the) door|service (door|exit)|car park|parking)\b/],
    ['ask_mike', /\bmike\b/],
    ['ask_rick', /\b(rick|old man|old-timer|oldtimer)\b/],
    ['ask_james', /\b(james|guard|officer|cop|screw|calloway)\b/],
    ['ask_warden', /\b(warden|boss|management|who runs)\b/],
    ['trust_q', /\b(trust|snitch|rat|working for|tell(ing)? the warden|informant|whose side|honest with me|lying to me|play(ing)? me)\b/],
    ['ask_self', /\b(what are you in for|in for|your story|about you|who are you|your deal|how long|your crime|what did you do|family|kids?|daughter|brother|wife|worked here|your life)\b/],
    ['advice', /\b(advice|tips?|rules|how (does|do) (this|things)|survive|what should i|new guy|new here|first day|help me)\b/],
    ['share_plan', /\b(i'?m (going to|gonna) (escape|break|get out|leave)|my plan|i plan|tonight i|when the power|i'?ll use the (drain|laundry)|planning to)\b/],
    ['joke', /\b(joke|funny|lol|haha|lmao|food|soap|weather|bored|boring)\b/],
    ['compliment', /\b(thanks?|thank you|appreciate|respect|cool|nice|good (man|guy)|legend|smart|wise|you'?re (great|alright|ok|okay))\b/],
    ['polite_officer', /\b(sir|officer|yes,? officer|no,? officer|understood|of course|keeping my head down|no trouble|nothing going on|heading to)\b/],
    ['silence', /\b(stay|stays|staying|remain) silent\b|look(s)? at the floor|^\s*\.\.\.\s*$/],
    ['in_trouble', /\b(am i in trouble|did i do something|what did i do|why me)\b/],
    ['greet', /\b(hi|hey|hello|yo|sup|howdy|good (morning|afternoon|evening)|what'?s up|how are you|how'?s it going|name'?s|i'?m new|i am new)\b/],
  ];
  function intentsOf(text) {
    const t = ' ' + text.toLowerCase().replace(/[’']/g, "'") + ' ';
    const out = [];
    for (const [k, re] of INTENTS) if (re.test(t)) out.push(k);
    // "offer/give" alone only counts as a bribe if cigarettes are mentioned or the player is clearly handing something over
    if (out.includes('offer_cigs') && !/\b(cig|smoke|pack)/.test(t) && !/\(offer|\(give|\(hand/.test(t)) out.splice(out.indexOf('offer_cigs'), 1);
    return out;
  }

  // ---------- helpers ----------
  const pick = (arr, id, key) => {
    // avoid repeating the line we used last time for this character + topic
    S.offLast = S.offLast || {};
    const k = id + ':' + key; let i = Math.floor(Math.random() * arr.length);
    if (arr.length > 1 && S.offLast[k] === i) i = (i + 1) % arr.length;
    S.offLast[k] = i; return arr[i];
  };
  const firstTime = (id, key) => {
    S.offUsed = S.offUsed || {}; S.offUsed[id] = S.offUsed[id] || {};
    const n = S.offUsed[id][key] || 0; S.offUsed[id][key] = n + 1; return n === 0;
  };
  const base = () => ({ reply: '', mood: 'neutral', rapport_change: 0, suspicion_change: 0, health_change: 0, new_memories: [], reveal: 'none', give_item: 'none', take_item: 'none', player_shared_escape_plan: false, end_conversation: false });
  const recentMemory = (id) => { const m = S.memories[id]; return m && m.length ? m[m.length - 1] : null; };

  // ---------- RICK ----------
  function rick(msg, it, opener) {
    const r = base(), t = S.rapport.rick, u = computeUnlocks('rick');
    if (opener) {
      if (opener.includes('first time')) { r.reply = pick(['Well, look at that. Fresh fish. You\'ve got the face of a man who still thinks the food\'s gonna get better.', 'New guy. Don\'t sit there, that\'s where Big Lou died. Kidding. Mostly.', 'Twelve years I\'ve been on this bench, and every new fish walks up to me like I\'m the information desk. What do you want, kid?'], 'rick', 'first'); r.mood = 'amused'; return r; }
      if (S.night) { r.reply = 'You\'re out after lights-out? Either you\'re brave or you\'re stupid, and I\'ve stopped being able to tell the difference. Make it quick.'; r.mood = 'wary'; return r; }
      const mem = recentMemory('rick');
      r.reply = t >= 50 ? pick(['There he is. Pull up a patch of concrete.', 'Back again? People will start saying we\'re friends. Can\'t have that.'], 'rick', 'back')
        : mem ? `You again. I haven't forgotten, by the way: ${mem.charAt(0).toLowerCase() + mem.slice(1)}. What now?`
          : pick(['You again. I\'m not a library, kid.', 'Still alive, huh? That\'s a start.'], 'rick', 'back');
      r.mood = t >= 50 ? 'friendly' : 'neutral'; return r;
    }
    if (it.includes('threat')) { r.reply = pick(['Twelve years in here, kid. You\'re not the scariest thing I\'ve seen today. You\'re not even the scariest thing I ate today.', 'Talk to me like that again and you can find your own way around this dump.'], 'rick', 'threat'); r.mood = 'angry'; r.rapport_change = -10; r.new_memories = ['Got mouthy with me']; return r; }
    if (it.includes('offer_cigs') && has('cigarettes')) {
      r.take_item = 'cigarettes'; r.rapport_change = 20; r.mood = 'pleased';
      r.reply = 'Now you\'re speaking my language. *pockets the pack* Nine smokes. You know what that is in here? That\'s respect, kid. Alright. Ask me something worth answering.';
      r.new_memories = ['Gave me a pack of smokes without me asking']; return r;
    }
    if (it.includes('offer_cigs')) { r.reply = 'Offer me what? Your charming personality? Come back with something I can smoke.'; r.mood = 'amused'; return r; }
    if (it.includes('share_plan')) { r.reply = 'Whoa. Keep your voice down. I don\'t want to know the details, and neither should anyone else in this yard. Especially the one who smiles a lot.'; r.mood = 'wary'; r.player_shared_escape_plan = true; return r; }
    if (it.includes('ask_map')) {
      if (u.map_sketch) { r.give_item = 'map_sketch'; r.mood = 'serious'; r.reply = 'Fine. *scratches something on the back of a commissary slip* Left at the first junction, left again, then follow the sound of the river. Get lost down there and nobody\'s finding you till spring.'; r.rapport_change = 2; return r; }
      if (!S.flags.drain_route) { r.reply = 'A map of what? The cafeteria? Turn left at the smell.'; r.mood = 'amused'; return r; }
      r.reply = 'Drawing you a map is the kind of thing that gets an old man thrown in the hole. I need to know you\'re worth it first.'; r.mood = 'wary'; return r;
    }
    if (it.includes('ask_escape')) {
      if (u.drain_route && !S.flags.drain_route) { r.reveal = 'drain_route'; r.mood = 'serious'; r.reply = 'Alright. Since you\'re not completely useless. Far south-east corner of this yard there\'s an old storm grate. Under it, a drain that runs out to the river culvert. Bolts are rusted solid. You\'d need a wrench, and the power out, so the floodlights die. I never told you this.'; r.rapport_change = 3; return r; }
      if (S.flags.drain_route) { r.reply = pick(['I told you about the grate. You need a wrench for the bolts, and the lights off. The rest is up to you.', 'Wrench. Dark. River. That\'s all the escape advice you get from me.'], 'rick', 'drainagain'); r.mood = 'serious'; return r; }
      r.reply = t < 20 ? pick(['First day and you\'re already asking about getting out? You\'re either stupid or a snitch. Which is it?', 'Kid, the last guy who asked me that on day one is now a cautionary tale.'], 'rick', 'esc0')
        : pick(['Maybe I know something. Maybe I don\'t. Trust is earned, and right now you\'re in the red.', 'There are ways. I don\'t hand them to people I\'ve known for a day. Prove you\'re not a rat.'], 'rick', 'esc1');
      r.mood = 'wary'; if (t < 20) r.rapport_change = -2; return r;
    }
    if (it.includes('ask_mike') || it.includes('trust_q')) {
      if (u.mike_warning && !S.flags.mike_warning) { r.reveal = 'mike_warning'; r.mood = 'serious'; r.reply = 'Mike? Mike smiles too much. I\'ve seen guys tell Mike their business and end up in solitary a week later. I think he talks to the warden. Whatever you\'re planning, he never hears it.'; return r; }
      r.reply = S.flags.mike_warning ? 'I already told you. Smile like that in here means somebody\'s paying for it.' : pick(['Mike\'s friendly. Real friendly. Too friendly, if you ask me. But nobody does.', 'Mike can get you things. Question is what he gets for them.'], 'rick', 'mike');
      r.mood = 'wary'; return r;
    }
    if (it.includes('ask_james') || it.includes('ask_warden')) {
      if (u.james_hint && !S.flags.james_hint) { r.reveal = 'james_hint'; r.mood = 'serious'; r.reply = 'James is by the book, but here\'s something: he hates the warden. Got shipped here for making noise about corruption at his last post. If you ever had something real on the warden, James is the one guard who\'d listen.'; return r; }
      r.reply = it.includes('ask_warden') ? 'The warden? Never comes down here. Doesn\'t need to. He\'s got people for that.' : pick(['James? Strict. Doesn\'t take bribes, doesn\'t take jokes. Don\'t give him a reason.', 'That one counts heads like it\'s a religion.'], 'rick', 'james');
      r.mood = 'neutral'; return r;
    }
    if (it.includes('framed') || it.includes('show_file')) {
      r.mood = 'thoughtful';
      if (has('case_file') && it.includes('show_file')) { r.reply = 'Release authorization... approved twenty-three days ago? And the warden put a hold on it. Kid, this isn\'t a mistake. Somebody wants you in here. You show this to the wrong person, it disappears. And so do you.'; if (firstTime('rick', 'file')) { r.rapport_change = 6; r.new_memories = ['Showed me proof the warden is holding him illegally']; } return r; }
      r.reply = 'Innocent, huh? Everybody in here is innocent. Ask around. *pause* ...But you say it different. I\'ll give you that.';
      if (firstTime('rick', 'framed')) { r.rapport_change = 6; r.new_memories = ['Swears he\'s innocent, and I half believe him']; } return r;
    }
    if (it.includes('ask_self')) {
      r.mood = 'thoughtful';
      r.reply = firstTime('rick', 'self') ? 'Twelve years. Life sentence. Armed robbery, says the paperwork. *looks at the fence* Let\'s just say the paperwork doesn\'t know everything. I\'ve got a little brother out there who does.'
        : pick(['I told you my story. I don\'t do encores.', 'Same as yesterday. Still in here. Still innocent of most things.'], 'rick', 'self2');
      if (S.offUsed.rick.self === 1) { r.rapport_change = 6; r.new_memories = ['Asked about my story and actually listened']; } return r;
    }
    if (it.includes('advice')) { r.reply = pick(['Rule one: don\'t touch another man\'s tray. Rule two: count the guards, not the days. Rule three: the one who smiles the most is the one to watch.', 'Keep your head down, your mouth shut, and your smokes hidden. In that order.'], 'rick', 'advice'); r.mood = 'neutral'; if (firstTime('rick', 'advice')) r.rapport_change = 4; return r; }
    if (it.includes('joke')) { r.reply = pick(['You want a joke? The meatloaf. That\'s the joke. Been running for twelve years.', 'Funny guy. Last funny guy I met is doing laundry in solitary.', 'The soap in here is so cheap it makes you dirtier. That\'s not a joke. That\'s a warning.'], 'rick', 'joke'); r.mood = 'amused'; if (firstTime('rick', 'joke')) r.rapport_change = 5; return r; }
    if (it.includes('compliment')) { r.reply = 'Easy with the sweet talk. I\'m old, not lonely.'; r.mood = 'amused'; if (firstTime('rick', 'compliment')) r.rapport_change = 3; return r; }
    if (it.includes('greet')) { r.reply = pick(['Yeah, yeah. Hello. Sit down before somebody thinks we\'re having a meeting.', 'Hey yourself. You look like you slept on that bunk. Nobody sleeps on that bunk.'], 'rick', 'greet'); r.mood = 'neutral'; if (firstTime('rick', 'greet')) r.rapport_change = 4; return r; }
    if (it.includes('bye')) { r.reply = 'Go on. Try not to die before dinner.'; r.end_conversation = true; return r; }
    r.reply = pick([
      t < 25 ? 'Kid, I\'ve got twelve years of patience and you\'re using it all up. Ask me something real. Or bring smokes.' : 'Hm. Ask me about this place, about the guards, about getting by. Not riddles.',
      'Was that English? Try again, slower.',
      'You talk a lot for a new fish. Try listening. It\'s how I lasted twelve years.',
    ], 'rick', 'filler');
    r.mood = 'neutral'; return r;
  }

  // ---------- MIKE ----------
  function mike(msg, it, opener) {
    const r = base(), t = S.rapport.mike, u = computeUnlocks('mike');
    if (opener) {
      if (opener.includes('first time')) { r.reply = 'Hey hey, new buddy! Mike. Everybody knows Mike. You need something, anything, smokes, soap that actually smells like soap, I\'m your guy. Welcome to paradise!'; r.mood = 'friendly'; return r; }
      if (S.night) { r.reply = 'Pal! What are you doing out here? *grins* Don\'t worry, Mike didn\'t see nothing. What\'s the plan?'; r.mood = 'curious'; return r; }
      r.reply = pick(['My favourite customer! What can Mike do for you today?', 'Buddy! I was just thinking about you. Good things, I swear.'], 'mike', 'back'); r.mood = 'friendly'; return r;
    }
    if (it.includes('threat')) { r.reply = 'Whoa, whoa, easy pal! We\'re friends here. *still smiling, but his eyes go cold* ...Friends don\'t talk like that.'; r.mood = 'cold'; r.rapport_change = -10; r.new_memories = ['Threatened me']; return r; }
    if (it.includes('share_plan')) {
      r.player_shared_escape_plan = true; r.mood = 'excited';
      r.reply = S.flags.confession ? 'Listen, buddy... after what I told you? Keep it to yourself. Even from me. Especially from me. Go and don\'t look back.' : 'No way! Buddy, that\'s genius. Tell me everything. Which night? Which door? I can help, I swear, Mike\'s got connections.';
      if (!S.flags.confession) r.new_memories = ['Told me his escape plan']; return r;
    }
    if ((it.includes('offer_cigs') || it.includes('ask_keycard')) && has('cigarettes') && it.includes('offer_cigs')) {
      r.take_item = 'cigarettes'; r.rapport_change = 12; r.mood = 'pleased';
      if (u.keycard) { r.give_item = 'keycard'; r.reply = 'Now we\'re talking business! *slides a plastic card across* Staff keycard. Opens the laundry. You didn\'t get it from me, I never met you, pleasure doing business, pal.'; }
      else r.reply = 'Ooh, the good stuff. Thanks, buddy! I\'ll remember this. Mike always remembers.';
      r.new_memories = ['Paid me in smokes']; return r;
    }
    if (it.includes('ask_keycard')) {
      if (u.keycard && t >= 35) { r.give_item = 'keycard'; r.mood = 'friendly'; r.reply = 'For you? Since we\'re pals? *glances around, palms you a keycard* Laundry door. Don\'t make me regret it, buddy.'; return r; }
      r.reply = has('keycard') ? 'You already got the card, pal. Don\'t get greedy.' : 'Maybe I got a little card that opens a little door. But Mike doesn\'t work for free, buddy. Smokes talk. Or be a real friend for a while.';
      r.mood = 'sly'; return r;
    }
    if (it.includes('ask_laundry') || it.includes('ask_escape')) {
      if (u.laundry_route && !S.flags.laundry_route) { r.reveal = 'laundry_route'; r.mood = 'sly'; r.reply = 'Since it\'s you. Laundry room\'s got a service exit to the staff car park. Spare guard jacket hangs right there. The door\'s alarmed, but if the power ever goes out... *wink* Heard there\'s a generator test coming.'; return r; }
      if (S.flags.laundry_route) { r.reply = 'Keycard, jacket, power out. Simple as one, two, three, buddy. Why, you thinking about it?'; r.mood = 'curious'; return r; }
      r.reply = it.includes('ask_escape') ? 'Escape? Ha! Buddy, why would you want to leave? *leans in* ...Just kidding. Get to know Mike first, then maybe Mike knows things.' : 'Laundry? Towels, sheets, steam. Very boring. Why do you ask, pal?';
      r.mood = 'curious'; return r;
    }
    if (it.includes('trust_q') || it.includes('ask_warden')) {
      if (u.confession && !S.flags.confession) { r.reveal = 'confession'; r.mood = 'ashamed'; r.reply = '*the smile finally drops* ...Yeah. I talk to the warden. Little things, for a parole hearing. My daughter Lily, she\'s six, I\'ve only ever seen her through glass. But you... you\'re the first guy in here who treated me like a person. I won\'t sell you out. I swear on Lily.'; r.new_memories = ['I told him the truth about the warden']; return r; }
      r.reply = S.flags.confession ? 'I meant it, buddy. On Lily. You\'re safe with me.' : pick(['Me? A rat? Buddy, that hurts. Right here. *taps chest, grinning*', 'Trust Mike? Everybody trusts Mike. That\'s the whole business model, pal.'], 'mike', 'trust');
      r.mood = S.flags.confession ? 'sincere' : 'sly'; return r;
    }
    if (it.includes('ask_self')) {
      r.mood = 'thoughtful';
      const fam = /family|kid|daughter|wife/.test(msg.toLowerCase());
      r.reply = fam ? 'Got a little girl. Lily. Six years old. *quiet for once* Only seen her in the visiting room. She thinks I\'m away for work. That\'s why I hustle, buddy. Gotta get out of here before she figures it out.'
        : 'Me? Little of this, little of that. Fraud, they called it. I call it creative accounting. I\'m the guy who gets things, pal.';
      if (firstTime('mike', fam ? 'family' : 'self')) { r.rapport_change = fam ? 10 : 5; if (fam) r.new_memories = ['Asked about Lily and actually cared']; } return r;
    }
    if (it.includes('ask_rick')) { r.reply = 'The old grump? Rick\'s a legend, buddy. A paranoid legend. He thinks everybody\'s a snitch. *laughs a little too loud*'; r.mood = 'nervous'; return r; }
    if (it.includes('ask_james')) { r.reply = 'James? Can\'t be bought. I tried. Twice. Guy looked at my smokes like they insulted his mother.'; r.mood = 'amused'; return r; }
    if (it.includes('framed') || it.includes('show_file')) { r.reply = 'Innocent? Buddy, I believe you, I believe everybody! *beat* ...You got proof of that? Proof\'s worth a lot in here. To the right people.'; r.mood = 'curious'; if (firstTime('mike', 'framed')) r.rapport_change = 3; return r; }
    if (it.includes('joke') || it.includes('compliment') || it.includes('greet')) {
      r.reply = pick(['Ha! I like you. I like everybody, but I like you more. Not to make the others jealous.', 'See, this is why we\'re gonna be best friends, pal.', 'You\'re alright, buddy. Stick with Mike, Mike looks after his friends.'], 'mike', 'nice');
      r.mood = 'friendly'; if (firstTime('mike', 'nice' + (it.includes('greet') ? 'g' : it.includes('joke') ? 'j' : 'c'))) r.rapport_change = 4; return r;
    }
    if (it.includes('advice')) { r.reply = 'Advice? Never pay full price, never say no to a favour, and never, ever eat the Thursday fish. You\'re welcome.'; r.mood = 'friendly'; if (firstTime('mike', 'advice')) r.rapport_change = 3; return r; }
    if (it.includes('bye')) { r.reply = 'Catch you later, buddy! Remember: you need it, Mike gets it.'; r.end_conversation = true; return r; }
    r.reply = pick(['Ha! Sure, sure. So... what can Mike get you today?', 'Buddy, you\'re losing me. Talk business. What do you need?', 'Hey, whatever you say, pal. Anything else on your mind? Anything... interesting?'], 'mike', 'filler');
    r.mood = 'friendly'; return r;
  }

  // ---------- OFFICER JAMES ----------
  function james(msg, it, opener) {
    const r = base(), sus = S.suspicion, u = computeUnlocks('james');
    if (opener) {
      if (D.interrogation) { r.reply = pick(['Stop right there, 4471. You\'ve been everywhere you shouldn\'t be today. Explain yourself.', '4471. Hands where I can see them. What exactly are you up to?'], 'james', 'stop'); r.mood = 'suspicious'; return r; }
      if (opener.includes('first time')) { r.reply = 'Inmate 4471. Keep moving. Count is at six. Don\'t be late.'; r.mood = 'stern'; return r; }
      if (S.night) { r.reply = 'You. Out of your cell after lights-out. Give me one reason not to write you up.'; r.mood = 'angry'; r.suspicion_change = 5; return r; }
      r.reply = sus > 50 ? 'You again. I\'m watching you, 4471.' : 'What is it, inmate?'; r.mood = 'stern'; return r;
    }
    if (it.includes('threat')) { r.reply = 'That\'s a write-up. Say one more word and it\'s the hole.'; r.mood = 'angry'; r.suspicion_change = 12; r.rapport_change = -10; r.new_memories = ['Was hostile when questioned']; return r; }
    if (it.includes('offer_cigs')) { r.reply = 'Are you trying to bribe a corrections officer? *holds out a hand* Contraband. Now.'; r.mood = 'angry'; r.suspicion_change = 12; if (has('cigarettes')) r.take_item = 'cigarettes'; r.new_memories = ['Tried to bribe me']; return r; }
    if (it.includes('share_plan') || (it.includes('ask_escape') && !it.includes('framed'))) {
      r.reply = it.includes('share_plan') ? 'Say that again. Slowly. Actually, don\'t. I heard you.' : 'Why would an inmate be asking about that? That question just went in my notebook.';
      r.mood = 'suspicious'; r.suspicion_change = it.includes('share_plan') ? 0 : 10; r.player_shared_escape_plan = it.includes('share_plan'); return r;
    }
    if (it.includes('show_file') && has('case_file')) {
      if (u.check_file && !S.flags.check_file) { r.reveal = 'check_file'; r.mood = 'shaken'; r.rapport_change = 10; r.reply = '*reads it twice. Goes very quiet.* ...Approved twenty-three days ago. Held by the warden. *folds it, hands it back* I\'ll look into this. Personally. Quietly. Keep your head down, 4471. And don\'t show this to anyone else.'; r.new_memories = ['Showed me a release order the warden buried']; return r; }
      if (S.flags.check_file) { r.reply = 'I said I\'m looking into it. Patience, 4471.'; r.mood = 'stern'; return r; }
      r.reply = 'You\'ve been acting shifty all week and now you want me to read your paperwork? Calm down first. Then we\'ll see.'; r.mood = 'suspicious'; return r;
    }
    if (it.includes('framed')) { r.reply = pick(['Everyone in here is innocent, 4471. The courts disagree.', 'If you\'ve got a claim, there\'s a process. Paper beats talk.'], 'james', 'framed'); r.mood = 'stern'; if (has('case_file')) r.reply += ' ...You have something on paper?'; return r; }
    if (it.includes('silence')) { r.reply = D.interrogation ? '*watches you for a long moment* ...Fine. Move along. I\'ve got my eye on you.' : 'Nothing to say? Good. Keep it that way.'; r.mood = 'stern'; r.suspicion_change = D.interrogation ? -3 : 0; return r; }
    if (it.includes('in_trouble')) { r.reply = 'That depends on you. Give me a reason not to search your cell.'; r.mood = 'suspicious'; return r; }
    if (it.includes('polite_officer') || it.includes('compliment') || it.includes('greet')) {
      const first = firstTime('james', 'polite');
      r.reply = D.interrogation ? pick(['*studies you* ...Alright. Move along, 4471. Slowly.', 'Hm. That checks out. For now. Go.'], 'james', 'pol_i') : pick(['Good. Keep it that way.', 'Noted, 4471.', 'Good answer.'], 'james', 'pol');
      r.mood = 'neutral'; r.suspicion_change = D.interrogation ? -6 : first ? -4 : -1; if (first) r.rapport_change = 4;
      if (D.interrogation) r.end_conversation = true; return r;
    }
    if (it.includes('ask_warden')) { r.reply = '*jaw tightens* The warden runs this facility. That\'s all you need to know.'; r.mood = 'guarded'; if (firstTime('james', 'warden')) r.rapport_change = 2; return r; }
    if (it.includes('ask_self')) { r.reply = 'Long enough to know when an inmate is fishing. Six months here. Eleven years before that, somewhere else. That\'s all you get.'; r.mood = 'guarded'; if (firstTime('james', 'self')) r.rapport_change = 3; return r; }
    if (it.includes('ask_keycard') || it.includes('ask_laundry') || it.includes('ask_map')) { r.reply = 'Keys, doors and maps are not inmate business. Consider yourself warned.'; r.mood = 'suspicious'; r.suspicion_change = 8; return r; }
    if (it.includes('ask_mike') || it.includes('ask_rick')) { r.reply = 'I don\'t discuss other inmates. Mind your own business.'; r.mood = 'stern'; return r; }
    if (it.includes('joke')) { r.reply = '*doesn\'t laugh* Is something funny, 4471?'; r.mood = 'stern'; return r; }
    if (it.includes('bye')) { r.reply = 'Move along.'; r.end_conversation = true; return r; }
    r.reply = D.interrogation ? 'That\'s not an answer. Try again, and this time make sense.' : pick(['Is there a point to this, inmate?', 'Get to the point or get moving.'], 'james', 'filler');
    r.mood = 'stern'; r.suspicion_change = D.interrogation ? 3 : 0; return r;
  }

  function reply(id, message) {
    const opener = message.startsWith('(') && !/^\((offer|give|hand|quietly|stay|show)/i.test(message) ? message : null;
    const it = opener ? [] : intentsOf(message);
    return (id === 'rick' ? rick : id === 'mike' ? mike : james)(message, it, opener);
  }

  function epilogue(key) {
    const lines = {
      escape: 'They never found the body, because there wasn\'t one. Somewhere downriver, a man in wet prison clothes started walking.',
      truth: 'The warden\'s office was empty by the end of the month. Twenty-three days late, inmate 4471 walked out through the front gate.',
      caught: 'Solitary is quiet. Quiet enough to start planning again.',
      betrayed: 'Mike got his parole hearing. He never looked anyone in the eye again.',
    };
    return lines[key] || 'Greyhollow keeps its secrets. For now.';
  }

  return { reply, epilogue };
})();
