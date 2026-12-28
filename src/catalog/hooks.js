// Habit-forming patterns Genie looks for in the words on the page and in the
// field names the server sends. `text` is matched against visible text only.
// `field` is matched against JSON keys from the site's own servers.

export const HOOKS = [
  {
    id: 'streak', name: 'Streaks',
    text: /\b(\d+[- ]day streak|your streak|keep your streak|streak (freeze|saver|repair)|lose your streak)\b/i,
    field: /^(current_?|longest_?|daily_?)?streak(_?(count|days|length|freeze))?$/i,
    why: 'Missing a day costs you something you built. People work harder to avoid a loss than to win the same amount.',
  },
  {
    id: 'points', name: 'Points, levels and badges',
    text: /\b(earn \d* ?(points|coins|xp)|\d+ xp|level \d+|next level|unlock (a |your )?(badge|reward|level)|leaderboard)\b/i,
    field: /^(xp|badges|achievements|leaderboard|loyalty_?points|reward_?points|next_?level|level_?progress)$/i,
    why: 'Small, frequent rewards make the next step feel close, so stopping feels like quitting early.',
  },
  {
    id: 'scarcity', name: 'Low stock warnings',
    text: /\b(only \d+ (left|remaining)|\d+ left in stock|almost gone|selling fast|low stock|limited (stock|quantity|quantities))\b/i,
    field: /^(low_?stock|scarcity|stock_?warning|units_?left|remaining_?stock)$/i,
    why: 'Things that look scarce feel more valuable, and there is less time to compare.',
  },
  {
    id: 'urgency', name: 'Deadlines',
    text: /\b(ends (today|tonight|soon|in \d+)|last chance|hurry|limited time|offer expires|today only|flash sale|expires in)\b/i,
    field: /^(countdown|expires_?in|offer_?ends(_?at)?|deal_?ends(_?at)?|urgency)$/i,
    why: 'A deadline moves the decision from "should I?" to "should I now?".',
  },
  {
    id: 'social', name: 'Other people are doing it',
    text: /\b(\d[\d,.]*k?\+? (people|others|shoppers|customers) (are |have )?(viewing|watching|bought|looking|viewed|joined)|in \d+ (carts|baskets)|trending now|most popular|best ?sellers?|loved by)\b/i,
    field: /^(viewers?_?(now|count)|people_?viewing|recent_?purchases|in_?carts|social_?proof)$/i,
    why: 'When people are unsure they copy the crowd.',
  },
  {
    id: 'personal-feed', name: 'Picked for you',
    text: /\b(for you|recommended for you|because you (watched|viewed|liked|bought|listened)|picked for you|you may also like|inspired by your|based on your)\b/i,
    field: /^(for_?you|recommendations|recommended_?items|personali[sz]ed(_?\w+)?)$/i,
    why: 'A feed that keeps guessing well trains you to open it without a goal.',
  },
  {
    id: 'progress', name: 'Unfinished progress',
    text: /\b(\d{1,3}% complete|complete your profile|step \d+ of \d+|\$[\d.]+ (away|more) (from|to|for) (free|unlock)|finish (setting up|your)|pick up where you left off|continue (watching|reading|learning))\b/i,
    field: /^(profile_?completion|onboarding_?progress|free_?shipping_?(threshold|remaining)|progress_?percent)$/i,
    why: 'Unfinished tasks stay on your mind. A bar that starts part full works better still.',
  },
  {
    id: 'referral', name: 'Invite and earn',
    text: /\b(refer a friend|invite (a )?friends?|give \$?\d+,? get \$?\d+)\b/i,
    field: /^(referral_?(code|link|bonus)|invite_?(code|link))$/i,
    why: 'Users bring in users, and inviting people makes you more committed too.',
  },
  {
    id: 'trial', name: 'Free start, paid later',
    text: /\b(start (your |a )?free trial|try (it )?free|free for \d+ (days|months)|cancel any ?time|first (month|order) free)\b/i,
    field: /^(trial_?(ends(_?at)?|days_?left|status)|is_?trial(ing)?)$/i,
    why: 'Once you own it, giving it up feels like a loss, even if you never paid.',
  },
  {
    id: 'discount-capture', name: 'Discount for your contact details',
    text: /\b(\d+% off your (first|next) (order|purchase)|sign up (and|to|for) (save|get)|join (the|our) list|unlock \d+% off)\b/i,
    field: null,
    why: 'A small gift creates a sense of debt, and gives the site a way to reach you after you leave.',
  },
];
