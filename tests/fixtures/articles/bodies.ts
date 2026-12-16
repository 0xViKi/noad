/**
 * Original article texts for the Reader Mode corpus (written for NoAd, GPL-3.0-or-later).
 * Each body: title, author, date, language, paragraphs (and optional extras).
 */
export interface Body {
  id: string;
  title: string;
  author: string;
  date: string; // YYYY-MM-DD
  lang: string;
  dir?: 'rtl';
  site: string;
  paragraphs: string[];
}

export const BODIES: Body[] = [
  {
    id: 'bees',
    title: 'The Quiet Rise of Rooftop Beekeeping',
    author: 'Maren Holt',
    date: '2026-03-14',
    lang: 'en',
    site: 'The City Ledger',
    paragraphs: [
      'On a flat roof above a laundromat on Carver Street, four white hives hum through the afternoon. Their keeper, a retired bus mechanic, checks them every Sunday with a smoker made from a coffee tin and a patience that he says he learned from diesel engines.',
      'Rooftop beekeeping has grown quietly over the last decade. City records show more than three hundred registered hives inside the ring road, up from fewer than forty when the registry opened. Most belong to hobbyists, but a growing number sit on hotels, schools and office blocks.',
      'The appeal is partly practical. Roofs are out of reach of vandals and curious dogs, they catch the morning sun, and the bees fly over the traffic rather than through it. Urban gardens, parks and street trees give a long flowering season that rural monocultures often cannot match.',
      'Ecologists are more cautious. Honeybees are managed livestock, and a dense population of hives can compete with wild bees for the same flowers. Several cities now ask new keepers to plant forage as well as install boxes, and some cap the number of hives per block.',
      'The honey itself tastes of the neighbourhood. Lime trees give a pale, sharp honey in early summer; by August it darkens with ivy and garden herbs. One keeper sells jars labelled only with a postcode, and says customers argue about which street tastes best.',
      'For the mechanic on Carver Street, the reward is simpler. He likes standing in the warm air above the traffic, listening to forty thousand insects get on with their work, and he likes that nobody below has any idea they are there.',
    ],
  },
  {
    id: 'trains',
    title: 'Night Trains Are Back, and This Time They Have Showers',
    author: 'Tomasz Wielicki',
    date: '2026-01-22',
    lang: 'en',
    site: 'Rail & Road Weekly',
    paragraphs: [
      'At ten past nine in the evening the sleeper pulls out of the station with a jolt that rattles the water glasses. By the time the conductor has checked tickets, the suburbs have gone dark and the bunks have been folded down into something close to a hotel room.',
      'Ten years ago most of these routes had been cut. Operators said the carriages were too old, the track charges too high and the passengers too few. Low-cost flights had taken the business travellers, and the backpackers were not enough to fill a train every night.',
      'The revival began with a handful of state operators who bought second-hand carriages and refurbished them. Demand surprised everyone. Several routes now sell out weeks ahead in summer, and new carriages with private cabins, showers and card-key doors are entering service.',
      'The economics remain difficult. A sleeper carriage carries a fraction of the passengers of a day coach and earns money only once per night. Staff must work long shifts, and a single cancelled connection can leave a whole train of passengers needing hotel rooms.',
      'Supporters argue that the comparison with flying is unfair. A night train turns travel time into sleeping time, starts and ends in city centres, and emits far less carbon per passenger. For a family with luggage, the door-to-door time can be close to that of a flight.',
      'Whether the boom lasts will depend on track access charges and on timetables that cross borders cleanly. For now, the dining car is full, the tea is hot, and somewhere past midnight the train slows for a border that nobody needs to wake up for.',
    ],
  },
  {
    id: 'containers',
    title: 'How a Steel Box Rebuilt the World Economy',
    author: 'Priya Natarajan',
    date: '2025-11-03',
    lang: 'en',
    site: 'Longform Review',
    paragraphs: [
      'Before the shipping container, loading a cargo ship was a matter of nets, hooks and human backs. Sacks of coffee, crates of machinery and barrels of oil were lifted one at a time, and a large vessel could spend more days in port than at sea.',
      'The idea of a standard box was not new, but making it work required agreement on sizes, corner fittings and locking mechanisms. Once a box could move from ship to train to truck without being opened, the cost of handling cargo fell by an order of magnitude.',
      'Ports changed shape almost overnight. Old waterfront districts, built around warehouses and dock labour, emptied out. New terminals rose on reclaimed land far from city centres, filled with gantry cranes that could lift a forty-foot box in less than two minutes.',
      'The effects spread far beyond the docks. Cheap, reliable shipping made it possible to split manufacturing across continents, sending parts back and forth several times before a product was finished. Supply chains became long, efficient and, as recent years showed, fragile.',
      'Dock workers bore much of the cost. Employment in many ports fell by more than ninety per cent within a generation. Unions negotiated buyouts and guaranteed incomes in some places; in others, whole communities lost the work that had defined them for a century.',
      'Today more than two hundred million container moves are made each year. The boxes are so ordinary that they have become housing, shops and art galleries, and most people never think about the fact that almost everything they own spent time inside one.',
    ],
  },
  {
    id: 'sourdough',
    title: 'What Actually Happens Inside a Sourdough Starter',
    author: 'Ines Carvalho',
    date: '2026-02-08',
    lang: 'en',
    site: 'Kitchen Science',
    paragraphs: [
      'A sourdough starter looks like nothing more than flour and water left on the counter, but it is a small ecosystem. Wild yeasts and lactic acid bacteria arrive on the flour, on your hands and from the air, and within a week they settle into a stable community.',
      'The bacteria do most of the early work. They ferment sugars into lactic and acetic acids, lowering the acidity until most other microbes cannot survive. This acid is what gives sourdough its tang and also what protects the starter from mould.',
      'The yeasts tolerate the acid well. They produce carbon dioxide, which raises the bread, and alcohol, which mostly bakes off. A healthy starter doubles in size a few hours after feeding and smells pleasantly sour, sometimes with notes of apple or yoghurt.',
      'Temperature changes the balance. A warm starter favours lactic acid and a milder flavour; a cool one shifts towards acetic acid and a sharper taste. Bakers who want a particular loaf often control temperature more carefully than any other variable.',
      'Contrary to legend, a starter does not need to be a hundred years old to make good bread. Studies of starters from around the world found that the local microbes take over within weeks, regardless of where the original culture came from.',
      'What a starter does need is regular food. Fed flour and water every day, it will stay lively for decades. Neglected in the fridge, it slows down but rarely dies, and a few feedings are usually enough to bring it back to life.',
    ],
  },
  {
    id: 'solar',
    title: 'Solar Panels Work Better in the Cold Than You Think',
    author: 'Anders Lindqvist',
    date: '2025-12-19',
    lang: 'en',
    site: 'Energy Notes',
    paragraphs: [
      'It seems obvious that solar panels belong in hot, sunny places. Yet a photovoltaic cell actually becomes more efficient as it gets colder. Heat increases the internal resistance of the cell, so a panel on a frosty morning can produce more power per unit of light than one baking in the desert.',
      'The real challenge in northern climates is the amount of light, not the temperature. Winter days are short and the sun stays low, so each square metre of panel receives far less energy. Snow cover can stop production entirely until it slides off or melts.',
      'Installers have learned to work with these conditions. Panels are mounted at steeper angles, which catches the low winter sun and helps snow slide away. Bifacial panels, which collect light on both sides, benefit from sunlight reflected off snow on the ground.',
      'The seasonal imbalance remains large. A system in the far north may produce ten times more electricity in June than in December. Without storage or a connection to the grid, households still need another source of power through the dark months.',
      'Even so, the numbers have shifted. Falling panel prices mean that a system which produces most of its energy in summer can still pay for itself within a decade, especially where summer demand for cooling or water pumping is high.',
      'For many homeowners the decision now rests less on climate than on roofs, regulations and grid tariffs. A cold, clear spring day remains one of the best days of the year for a solar panel, whatever the thermometer says.',
    ],
  },
  {
    id: 'octopus',
    title: 'The Octopus That Remembered Its Keeper',
    author: 'Dr. Leila Haddad',
    date: '2026-04-02',
    lang: 'en',
    site: 'Field & Lab',
    paragraphs: [
      'Aquarium staff have long told stories about octopuses that recognise individual people. One animal reportedly squirted water at a single volunteer every time she passed its tank, while ignoring everyone else who walked by in the same uniform.',
      'Controlled experiments now support those stories. In one study, octopuses were exposed to two people dressed identically, one of whom always offered food and the other of whom gently touched them with a bristly stick. Within a week, the animals approached one and avoided the other.',
      'This is remarkable for an animal whose evolutionary history split from ours more than five hundred million years ago. Octopus brains are organised very differently from vertebrate brains, with much of their nervous system distributed through the arms.',
      'Their learning abilities seem tuned to a short, solitary life. Most octopuses live only one or two years and never meet their parents. Everything they know about hunting, hiding and escaping must be learned quickly and alone.',
      'Researchers caution against reading too much human meaning into these behaviours. Recognising a person who brings food or causes discomfort is a useful skill for any animal that lives near predators and competitors, and it does not require affection.',
      'Still, anyone who has watched an octopus study a jar lid, test it with one arm and then unscrew it with another finds it hard not to feel that something is looking back. The animals are, at the very least, paying close attention.',
    ],
  },
  {
    id: 'libraries',
    title: 'Why Public Libraries Are Busier Than Ever',
    author: 'Grace Okonkwo',
    date: '2025-10-11',
    lang: 'en',
    site: 'Civic Matters',
    paragraphs: [
      'When digital books arrived, many predicted that public libraries would empty out within a generation. Instead, visitor numbers in many cities have returned to or exceeded their earlier peaks, although the reasons people come have changed considerably.',
      'Books are still borrowed in large numbers, but libraries now lend laptops, internet hotspots, sewing machines and even musical instruments. Meeting rooms are booked weeks ahead by tutoring groups, small businesses and residents who have nowhere else to gather.',
      'For many visitors the main attraction is simply a warm, quiet place where nobody expects them to buy anything. In a city where cafes charge for a seat and parks offer no shelter, the library has become one of the last free indoor public spaces.',
      'This success brings pressure. Librarians increasingly handle questions about housing, benefits and health that once went to other services. Staff training has expanded to include crisis support, and some branches now host social workers several days a week.',
      'Funding has not always kept pace. Budgets are often set by formulas based on book loans rather than visits or programmes, which undercounts much of what modern libraries do. Several cities are revising those formulas after campaigns by staff and users.',
      'The building on the corner, with its returns slot and its noticeboard of language classes, turns out to be a surprisingly flexible institution. It has survived the printing press, the paperback and the internet, and it is still finding new reasons to stay open late.',
    ],
  },
  {
    id: 'bicycles',
    title: 'Bringing a Forty-Year-Old Bicycle Back to Life',
    author: 'Sam Whitfield',
    date: '2026-05-17',
    lang: 'en',
    site: 'Workshop Diaries',
    paragraphs: [
      'The bicycle arrived in a hatchback with flat tyres, a rusted chain and a saddle that had split along the seam. Underneath the grime was a steel frame with lugged joints and the faded transfers of a small workshop that closed decades ago.',
      'The first job is always to take everything apart. Bearings are cleaned and inspected, cables and housing are replaced, and every bolt is soaked in penetrating oil before anyone puts a spanner on it. Old threads are soft and easy to strip.',
      'Old bicycles often use standards that have since disappeared. Bottom brackets, headsets and seatposts may need unusual sizes, and some parts can only be found second-hand. Online forums and local swap meets become essential sources of advice and spares.',
      'Paint is the most difficult decision. A full respray makes the bike look new but erases its history; touching up chips and polishing the original finish keeps its character. Many restorers now prefer to stabilise rust and leave honest wear visible.',
      'Wheels deserve special attention. Rims and spokes can be cleaned and retensioned, but tyres and rim tape should always be replaced. A careful truing session on an old wheel can take longer than assembling the rest of the bike.',
      'When the work is done, the reward is a machine that rides almost silently, with the springy feel that steel frames are known for. It will probably outlast most of the new bicycles parked beside it, as long as someone keeps its chain oiled.',
    ],
  },
  {
    id: 'birds',
    title: 'City Birds Are Changing Their Songs',
    author: 'Hannah Fischer',
    date: '2026-06-05',
    lang: 'en',
    site: 'Nature Desk',
    paragraphs: [
      'Listen carefully on a busy street in spring and you may notice that the birds sound different from their relatives in the countryside. Researchers recording great tits in dozens of cities found that urban birds sing at higher pitches and shorter intervals.',
      'The leading explanation is traffic noise. Engines and tyres produce a low rumble that masks the lower notes of many songs. Birds that sing higher are more likely to be heard by rivals and potential mates, so the higher songs become more common.',
      'Some birds also change when they sing. Robins in brightly lit city centres have been recorded singing at night, when streets are quieter, rather than only at dawn. Artificial light may also shift their internal clocks and the timing of breeding.',
      'These changes may have costs. Higher notes do not travel as far, and songs that are shortened to fit between noises may carry less information about the singer. Females in some species prefer lower, more complex songs when they can hear them clearly.',
      'During the quiet streets of recent lockdowns, scientists had an unusual natural experiment. In several cities, birds sang more softly and with lower frequencies when traffic disappeared, suggesting that much of the change is flexible rather than inherited.',
      'For people, the lesson is that urban noise does not only affect us. Quieter road surfaces, lower speed limits and more trees can make cities easier to hear for every species that has to share them, including the ones that sing.',
    ],
  },
  {
    id: 'opensource',
    title: 'The Unpaid Work That Keeps the Internet Running',
    author: 'Kenji Watanabe',
    date: '2026-07-28',
    lang: 'en',
    site: 'Dev Dispatch',
    paragraphs: [
      'Behind most websites and apps sits a pile of open-source libraries, many of them maintained by a single person in their spare time. A small parser or date library can be downloaded millions of times a week while its maintainer answers bug reports late at night.',
      'The arrangement works surprisingly well most of the time. Volunteers fix bugs because they enjoy it, because they need the fix themselves or because they feel responsible for something they built. Companies benefit enormously while contributing very little.',
      'Problems appear when maintainers burn out or step away. Security vulnerabilities can sit unpatched, and projects can be handed over to strangers without anyone noticing. Several high-profile incidents have shown how fragile these chains of trust can be.',
      'Funding programmes have grown in response. Some companies now pay engineers to work on the projects they depend on, and foundations offer grants for security audits and maintenance. The amounts remain small compared with the value these projects create.',
      'Maintainers also ask for something cheaper than money: respect for their time. Clear bug reports, tested patches and patience with release schedules make a real difference to people who are already doing a second job for free.',
      'The next time a page loads smoothly, there is a good chance that dozens of volunteers made it possible. Most of them will never be thanked, and many of them would be satisfied with a well-written issue and a pull request that passes its tests.',
    ],
  },
  {
    id: 'de-forest',
    title: 'Der Wald nach dem Sturm',
    author: 'Katrin Becker',
    date: '2026-02-26',
    lang: 'de',
    site: 'Landbote',
    paragraphs: [
      'Drei Jahre nach dem großen Sturm stehen im Revier oberhalb des Dorfes noch immer umgestürzte Fichten kreuz und quer. Zwischen den Stämmen wachsen inzwischen junge Birken, Ebereschen und Brombeeren, und der Boden ist heller als je zuvor.',
      'Lange galt es als selbstverständlich, solche Flächen schnell zu räumen und neu aufzuforsten. Heute lassen viele Förster einen Teil des Totholzes bewusst liegen. Es speichert Wasser, schützt junge Bäume vor Wildverbiss und bietet Käfern und Pilzen Lebensraum.',
      'Die Natur verjüngt sich auf solchen Flächen oft schneller als erwartet. Pionierbäume schließen die Lücken innerhalb weniger Jahre, und darunter keimen Buchen und Eichen, die mit Trockenheit besser zurechtkommen als die Fichten, die hier einst gepflanzt wurden.',
      'Nicht alle sind von diesem Ansatz überzeugt. Waldbesitzer fürchten Einnahmeverluste und Borkenkäfer, Spaziergänger vermissen die gewohnten Wege. Die Gemeinde hat deshalb einige Flächen geräumt und andere als Beobachtungsflächen ausgewiesen.',
      'Wer heute durch das Revier wandert, sieht beides nebeneinander. Der Unterschied ist deutlich: Wo das Holz liegen blieb, ist es kühler, feuchter und lauter von Vögeln. Die Förster wollen die Entwicklung noch viele Jahre lang dokumentieren.',
    ],
  },
  {
    id: 'ru-lake',
    title: 'Зимняя рыбалка на Ладоге',
    author: 'Андрей Соколов',
    date: '2026-01-09',
    lang: 'ru',
    site: 'Северный вестник',
    paragraphs: [
      'В начале января на льду Ладожского озера появляются первые палатки рыбаков. Лёд у берега уже держит человека, но опытные рыболовы всё равно проверяют каждый шаг пешнёй и не уходят далеко от проторённых тропинок.',
      'Зимняя рыбалка здесь давно стала больше, чем способом добыть еду. Для многих это повод провести день на свежем воздухе, встретиться с друзьями и выпить горячего чаю из термоса, глядя на бескрайнюю белую равнину.',
      'Каждый год спасатели предупреждают о трещинах и промоинах. Ветер может оторвать льдину от берега за несколько часов, и тогда рыбаков приходится снимать вертолётом. Местные жители советуют следить за прогнозом и не выходить на лёд в оттепель.',
      'Улов зависит от погоды и терпения. Чаще всего попадаются окунь и плотва, реже судак и налим. Некоторые рыбаки сверлят десятки лунок за день, переходя с места на место, а другие часами сидят над одной, надеясь на удачу.',
      'К вечеру палатки пустеют, и на льду остаются только следы снегоходов. Рыбаки возвращаются домой уставшими, но довольными, и уже обсуждают, куда отправятся в следующие выходные.',
    ],
  },
  {
    id: 'ja-tea',
    title: '茶畑の春',
    author: '佐藤 美咲',
    date: '2026-04-20',
    lang: 'ja',
    site: '地域だより',
    paragraphs: [
      '四月の終わり、静岡の山あいにある茶畑では、一番茶の摘み取りが始まります。朝露が残るうちから、農家の人々は機械と手作業を組み合わせて、柔らかい新芽を丁寧に収穫していきます。この時期の茶葉は香りが強く、甘みも豊かだと言われています。',
      '近年は気候の変化によって、霜の被害が心配されるようになりました。夜の冷え込みが厳しい日には、畑に立てられた防霜ファンが回り、上空の暖かい空気を茶の木に送ります。それでも被害を完全に防ぐことは難しいそうです。',
      '若い世代の就農者も少しずつ増えています。インターネットで直接お客さんに販売したり、茶畑を案内する体験ツアーを開いたりと、新しい取り組みが広がっています。伝統を守りながら、時代に合った形を探しているのです。',
      '摘み取られた茶葉は、その日のうちに工場で蒸され、揉まれ、乾燥されます。工程ごとに職人が香りや手触りを確かめ、細かく調整していきます。良いお茶ができるかどうかは、この数時間にかかっていると言っても過言ではありません。',
      '新茶の季節になると、地元の直売所には多くの人が訪れます。淹れたての一杯を味わいながら、農家の人と話をするのも楽しみのひとつです。春の山の香りが、湯のみの中にそのまま閉じ込められているようです。',
    ],
  },
  {
    id: 'ar-market',
    title: 'سوق الكتب القديمة في المدينة',
    author: 'سارة الخطيب',
    date: '2026-03-30',
    lang: 'ar',
    dir: 'rtl',
    site: 'صحيفة المدينة',
    paragraphs: [
      'في صباح كل جمعة يمتلئ الشارع الضيق خلف المسجد القديم بطاولات خشبية تحمل آلاف الكتب المستعملة. يأتي الباعة قبل شروق الشمس ليرتبوا بضاعتهم، بينما يبدأ الزبائن الأوائل بالتجول بحثاً عن كتاب نادر أو طبعة قديمة.',
      'يقول أحد الباعة إنه ورث هذه المهنة عن والده، وإن السوق كان في الماضي أكبر بكثير. ومع ذلك ما زال كثير من الطلاب والقراء يفضلون الكتب الورقية الرخيصة على الكتب الإلكترونية، ويجدون هنا ما لا يجدونه في المكتبات الحديثة.',
      'تتنوع الكتب المعروضة بين الروايات والشعر والكتب المدرسية والمجلات القديمة. وأحياناً يعثر الزوار على كتب تحمل إهداءات بخط اليد أو ملاحظات كتبها قراء سابقون في الهوامش، وهو ما يمنح كل كتاب قصة خاصة به.',
      'تواجه السوق تحديات كثيرة، منها ارتفاع الإيجارات وقلة الدعم من البلدية. لكن مجموعة من المتطوعين بدأت تنظيم أمسيات للقراءة في الساحة المجاورة، على أمل أن تجذب جيلاً جديداً من القراء إلى المكان.',
      'عند الظهيرة تبدأ الطاولات بالتناقص، ويجمع الباعة ما تبقى من كتبهم في صناديق كرتونية. ويغادر الزوار وفي أيديهم أكياس ثقيلة، وقد وعد كثيرون منهم بالعودة في الأسبوع المقبل.',
    ],
  },
  {
    id: 'es-coast',
    title: 'La costa que se queda sin arena',
    author: 'Lucía Moreno',
    date: '2025-09-15',
    lang: 'es',
    site: 'Diario del Litoral',
    paragraphs: [
      'En la playa del pueblo, los vecinos más mayores recuerdan que antes había que caminar casi cien metros de arena para llegar al agua. Hoy, en invierno, las olas golpean directamente el paseo marítimo y han arrancado parte de la barandilla.',
      'La erosión costera tiene varias causas. Los embalses construidos río arriba retienen los sedimentos que antes alimentaban las playas, y los puertos y espigones alteran las corrientes que reparten la arena a lo largo de la costa.',
      'Durante años, la solución habitual fue traer arena en camiones o dragarla del fondo marino. Es una medida cara y temporal: cada temporal fuerte se lleva buena parte de la arena aportada, y hay que repetir la operación casi cada año.',
      'Algunos municipios están probando otras estrategias, como recuperar las dunas, retirar construcciones de primera línea o permitir que la playa se desplace tierra adentro. Son decisiones difíciles, porque afectan a viviendas y negocios.',
      'Los científicos coinciden en que el problema se agravará con la subida del nivel del mar. La pregunta ya no es si la costa cambiará, sino cómo se adaptarán los pueblos que viven de ella durante las próximas décadas.',
    ],
  },
  {
    id: 'fr-bakery',
    title: 'Le dernier boulanger du village',
    author: 'Julien Mercier',
    date: '2026-05-04',
    lang: 'fr',
    site: 'La Gazette des Campagnes',
    paragraphs: [
      'Chaque nuit, à trois heures, la lumière s’allume dans la petite boulangerie de la place de l’église. Depuis trente-cinq ans, le même boulanger pétrit la pâte, surveille le four à bois et prépare les premières baguettes avant que le village ne se réveille.',
      'Il y avait autrefois quatre boulangeries dans la commune. Les autres ont fermé les unes après les autres, faute de repreneur ou face à la concurrence des supermarchés installés au bord de la route nationale. La sienne est la dernière à résister.',
      'Les habitants mesurent ce que représente ce commerce. Au-delà du pain, c’est un lieu où l’on échange des nouvelles, où les personnes âgées viennent chaque matin et où les enfants s’arrêtent en rentrant de l’école pour acheter un croissant.',
      'Le boulanger approche de la retraite et cherche quelqu’un pour prendre la suite. La mairie a proposé de baisser le loyer du local, et plusieurs jeunes artisans sont déjà venus visiter, mais aucun n’a encore signé.',
      'En attendant, il continue son travail comme si de rien n’était. Il dit qu’il ne fermera pas tant qu’il pourra porter un sac de farine, et que le village mérite de sentir encore longtemps l’odeur du pain chaud au petit matin.',
    ],
  },
];

/** A tutorial with code (docs layout). */
export const TUTORIAL = {
  id: 'csv',
  title: 'Reading Large CSV Files Without Running Out of Memory',
  author: 'Ravi Menon',
  date: '2026-08-12',
  lang: 'en',
  site: 'DevGuide',
  intro: [
    'Loading a whole CSV file into memory is convenient until the file grows to several gigabytes. At that point a simple script can slow to a crawl or crash, even on a machine with plenty of RAM. The solution is to process the file as a stream of rows instead of a single block.',
    'Most languages offer a streaming reader that returns one row at a time. In Python, the built-in csv module already works this way: it reads lines lazily from the file object and parses each one only when you ask for it.',
  ],
  code: 'import csv\n\nwith open("orders.csv", newline="") as f:\n    reader = csv.DictReader(f)\n    total = 0\n    for row in reader:\n        total += float(row["amount"])\nprint(total)',
  middle: [
    'Because only one row is held in memory at a time, this loop uses roughly the same amount of memory whether the file has a thousand rows or a billion. The trade-off is that you cannot easily look back at earlier rows unless you store them yourself.',
    'When you need grouped results, keep only the aggregates. A dictionary of running totals per customer is usually far smaller than the file itself. If even that grows too large, split the work by key into several passes or use an on-disk database.',
  ],
  table: [
    ['Option', 'Default', 'Meaning'],
    ['delimiter', ',', 'The character that separates fields'],
    ['quotechar', '"', 'The character that wraps fields containing delimiters'],
    ['newline', 'None', 'Pass an empty string so the reader handles line endings'],
  ],
  outro: [
    'Finally, measure before optimising further. Reading from a compressed file, a network share or a slow disk can dominate the run time, and a profiler will show quickly whether parsing or input is the real bottleneck.',
  ],
};

/** A recipe (recipe layout). */
export const RECIPE = {
  id: 'soup',
  title: 'Roasted Tomato and Red Pepper Soup',
  author: 'Amelia Brooks',
  date: '2026-09-21',
  lang: 'en',
  site: 'Weeknight Table',
  intro: [
    'Roasting the vegetables before they go into the pot is what turns this simple soup into something deep and slightly smoky. It takes about an hour, most of which is oven time, and it freezes well for busy evenings later in the month.',
    'Use the ripest tomatoes you can find. Late-summer plum tomatoes are ideal, but a mix of varieties works well, and even slightly soft tomatoes that are past their best for salads will give a sweet, rich result.',
  ],
  ingredients: [
    '1 kg ripe tomatoes, halved',
    '2 red peppers, deseeded and quartered',
    '1 onion, cut into wedges',
    '4 cloves garlic, unpeeled',
    '3 tablespoons olive oil',
    '500 ml vegetable stock',
    'Salt, pepper and a pinch of smoked paprika',
  ],
  steps: [
    'Heat the oven to 200 degrees. Spread the tomatoes, peppers, onion and garlic on a large tray, drizzle with the oil and season well with salt and pepper.',
    'Roast for 40 to 45 minutes, until the edges of the peppers are blackened and the tomatoes have collapsed. Squeeze the garlic out of its skins.',
    'Tip everything into a pan with the stock and paprika, simmer for ten minutes, then blend until smooth. Taste and adjust the seasoning before serving.',
  ],
};

/** A data report (table layout). */
export const REPORT = {
  id: 'report',
  title: 'Annual Water Quality Report for the River Alder',
  author: 'Environmental Monitoring Unit',
  date: '2026-02-01',
  lang: 'en',
  site: 'County Environment Office',
  intro: [
    'This report summarises water samples taken at five stations along the River Alder between January and December. Samples were collected monthly and analysed for dissolved oxygen, nitrate, phosphate and the presence of indicator bacteria.',
    'Overall water quality improved compared with the previous year. Dissolved oxygen remained above the threshold for healthy fish populations at every station, and nitrate levels fell at the three downstream sites after changes at the treatment works.',
  ],
  table: [
    ['Station', 'Dissolved oxygen (mg/l)', 'Nitrate (mg/l)', 'Phosphate (mg/l)'],
    ['A — Source', '10.8', '2.1', '0.04'],
    ['B — Mill Bridge', '10.1', '3.4', '0.07'],
    ['C — Treatment works', '8.9', '6.2', '0.19'],
    ['D — Meadow Lane', '9.4', '5.1', '0.12'],
    ['E — Estuary', '8.7', '4.8', '0.10'],
  ],
  outro: [
    'Phosphate remains the main concern below the treatment works, where concentrations exceeded the target in six of twelve months. Further investment in phosphate removal is planned for the coming year and will be assessed in the next report.',
    'Bacterial counts were within bathing water limits at all stations except after heavy rainfall in July, when storm overflows discharged into the river for a total of eleven hours. Residents were advised not to swim for two days.',
  ],
};
