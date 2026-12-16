/**
 * Brands that phishing kits copy most often. `labels` are the second-level names the brand
 * uses; any registrable domain with one of these names (`paypal.com`, `paypal.de`) counts as
 * the brand's own. `domains` lists other domains the brand owns.
 *
 * The list is small on purpose: every name added here can produce false positives.
 */
export interface Brand {
  name: string;
  labels: readonly string[];
  domains?: readonly string[];
}

export const BRANDS: readonly Brand[] = [
  {
    name: 'Google',
    labels: ['google', 'gmail', 'youtube'],
    domains: [
      'googleusercontent.com',
      'gstatic.com',
      'googleapis.com',
      'goo.gl',
      'youtu.be',
      'ytimg.com',
      'googlevideo.com',
      'withgoogle.com',
      'blogger.com',
      'blogspot.com',
      'g.co',
    ],
  },
  {
    name: 'Microsoft',
    labels: [
      'microsoft',
      'outlook',
      'office',
      'office365',
      'microsoftonline',
      'onedrive',
      'sharepoint',
      'hotmail',
      'xbox',
    ],
    domains: [
      'live.com',
      'msn.com',
      'bing.com',
      'azure.com',
      'windows.net',
      'office.net',
      'skype.com',
      'msft.net',
      'aka.ms',
      'msauth.net',
    ],
  },
  {
    name: 'Apple',
    labels: ['apple', 'icloud', 'itunes'],
    domains: ['apple.news', 'cdn-apple.com', 'mzstatic.com'],
  },
  {
    name: 'Amazon',
    labels: ['amazon', 'amazonaws'],
    domains: [
      'amzn.to',
      'a2z.com',
      'media-amazon.com',
      'ssl-images-amazon.com',
      'primevideo.com',
      'audible.com',
    ],
  },
  {
    name: 'PayPal',
    labels: ['paypal'],
    domains: ['paypalobjects.com', 'paypal-community.com', 'paypal.me', 'braintreegateway.com', 'venmo.com'],
  },
  {
    name: 'Meta',
    labels: ['facebook', 'instagram', 'whatsapp', 'messenger'],
    domains: ['fb.com', 'fbcdn.net', 'meta.com', 'cdninstagram.com', 'wa.me', 'facebook.net', 'fb.me'],
  },
  { name: 'Netflix', labels: ['netflix'], domains: ['nflxext.com', 'nflximg.net', 'nflxvideo.net'] },
  { name: 'LinkedIn', labels: ['linkedin'], domains: ['licdn.com', 'lnkd.in'] },
  { name: 'X (Twitter)', labels: ['twitter'], domains: ['x.com', 't.co', 'twimg.com'] },
  { name: 'GitHub', labels: ['github'], domains: ['githubusercontent.com', 'githubassets.com', 'github.io'] },
  { name: 'Dropbox', labels: ['dropbox'], domains: ['dropboxusercontent.com', 'db.tt'] },
  { name: 'Adobe', labels: ['adobe'], domains: ['adobelogin.com', 'typekit.net', 'adobesign.com'] },
  { name: 'Yahoo', labels: ['yahoo'], domains: ['yimg.com'] },
  { name: 'eBay', labels: ['ebay'], domains: ['ebaystatic.com', 'ebayimg.com'] },
  { name: 'Chase', labels: ['chase', 'jpmorgan', 'jpmorganchase'] },
  { name: 'Wells Fargo', labels: ['wellsfargo'], domains: ['wf.com'] },
  { name: 'Bank of America', labels: ['bankofamerica'], domains: ['bofa.com', 'ml.com', 'merrilledge.com'] },
  { name: 'Citi', labels: ['citibank', 'citi'], domains: ['citigroup.com'] },
  { name: 'HSBC', labels: ['hsbc'] },
  { name: 'Barclays', labels: ['barclays', 'barclaycard'] },
  { name: 'Santander', labels: ['santander'] },
  { name: 'American Express', labels: ['americanexpress', 'amex'], domains: ['aexp.com', 'aexp-static.com'] },
  { name: 'Coinbase', labels: ['coinbase'] },
  { name: 'Binance', labels: ['binance'], domains: ['bnbstatic.com'] },
  { name: 'Kraken', labels: ['kraken'] },
  { name: 'MetaMask', labels: ['metamask'] },
  {
    name: 'Steam',
    labels: ['steampowered', 'steamcommunity'],
    domains: ['steamstatic.com', 'steamusercontent.com'],
  },
  { name: 'Discord', labels: ['discord', 'discordapp'], domains: ['discord.gg', 'discordcdn.com'] },
  { name: 'Telegram', labels: ['telegram'], domains: ['t.me', 'telegram.org'] },
  { name: 'Roblox', labels: ['roblox'], domains: ['rbxcdn.com'] },
  { name: 'Spotify', labels: ['spotify'], domains: ['scdn.co', 'spotifycdn.com'] },
  { name: 'DocuSign', labels: ['docusign'], domains: ['docusign.net'] },
  { name: 'DHL', labels: ['dhl'] },
  { name: 'FedEx', labels: ['fedex'] },
  { name: 'USPS', labels: ['usps'] },
  { name: 'WeTransfer', labels: ['wetransfer'], domains: ['we.tl'] },
  { name: 'Booking.com', labels: ['booking'], domains: ['bstatic.com'] },
  { name: 'Airbnb', labels: ['airbnb'], domains: ['muscache.com'] },
  { name: 'Walmart', labels: ['walmart'], domains: ['walmartimages.com'] },
];

/** Words that phishing hosts put next to a brand name (`paypal-secure-login.com`). */
export const PHISHING_KEYWORDS: readonly string[] = [
  'login',
  'signin',
  'logon',
  'verify',
  'verification',
  'secure',
  'security',
  'account',
  'accounts',
  'update',
  'confirm',
  'support',
  'help',
  'service',
  'auth',
  'authenticate',
  'wallet',
  'billing',
  'payment',
  'unlock',
  'recover',
  'recovery',
  'suspended',
  'alert',
  'webscr',
  'id',
  'password',
  'reset',
  'validate',
  'claim',
  'refund',
  'invoice',
];

/** Brand names of fewer than this many letters are not used for typo matching (too many real words). */
export const MIN_TYPO_LENGTH = 6;
