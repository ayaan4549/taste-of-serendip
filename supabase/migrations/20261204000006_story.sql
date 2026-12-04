-- Our Story & Sri Lankan Food Heritage: editable editorial content.
-- Every section carries an "evidence" label so the site can distinguish documented history,
-- cultural influence, debated origins and modern adaptations. All text is editable in /admin.

create table public.story_page (
  id smallint primary key default 1 check (id = 1),
  hero_image_url text,
  hero_image_alt text default 'Sri Lanka',
  headline text not null default 'A Taste of Sri Lanka. A Journey Through Its Cultures.',
  subheadline text default 'One island, many communities, and centuries of trade, travel and home cooking: all on one table.',
  cta_heading text not null default 'Discover the Flavours of Serendip',
  cta_button text not null default 'Explore Our Menu',
  seo_description text default 'The story of Taste of Serendip and the Sinhala, Tamil, Sri Lankan Muslim and Malay food traditions behind our Sri Lankan kitchen in Glasgow.',
  updated_at timestamptz not null default now()
);

create table public.story_sections (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('tradition','influence','home_cooking','dish','timeline')),
  sort_order int not null default 0,
  kicker text,
  title text not null,
  body text not null default '',
  period_label text,
  evidence text check (evidence in ('documented','influence','debated','modern')),
  image_url text,
  image_alt text,
  menu_item_slugs text[] not null default '{}',
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index story_sections_kind_idx on public.story_sections(kind, sort_order);

create trigger trg_story_page_updated before update on public.story_page for each row execute function public.set_updated_at();
create trigger trg_story_sections_updated before update on public.story_sections for each row execute function public.set_updated_at();

alter table public.story_page enable row level security;
alter table public.story_sections enable row level security;
create policy "public read" on public.story_page for select to anon, authenticated using (true);
create policy "admin write" on public.story_page for update to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
create policy "anon read published" on public.story_sections for select to anon using (is_published);
create policy "auth read" on public.story_sections for select to authenticated using (is_published or public.has_role((select auth.uid()), 'admin'));
create policy "admin insert" on public.story_sections for insert to authenticated with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin update" on public.story_sections for update to authenticated using (public.has_role((select auth.uid()), 'admin')) with check (public.has_role((select auth.uid()), 'admin'));
create policy "admin delete" on public.story_sections for delete to authenticated using (public.has_role((select auth.uid()), 'admin'));

insert into public.story_page (id) values (1) on conflict do nothing;

-- Owner's story placeholder (kept in site_pages so the existing page editor works)
update public.site_pages set title = 'Our Story', body =
$md$*[Owner: replace this with your own story, in your own words. For example: who you are, how you learned to cook these dishes, and why you started Taste of Serendip in Glasgow. Please don't include anything that isn't true: no invented awards, history or family memories.]*

Taste of Serendip brings the food of Sri Lanka to Glasgow. Our menu draws on the island's Sinhala, Tamil, Sri Lankan Muslim and Malay kitchens, cooked fresh to order for collection and local delivery.$md$
where slug = 'our-story';

insert into public.story_sections (kind, sort_order, kicker, title, body, evidence, menu_item_slugs) values
-- Four food traditions
('tradition',1,'Sinhala kitchens','Rice, coconut and the island''s everyday table',
$md$For most Sinhala families, a meal means **rice and curry**: a plate of rice surrounded by several curries, a coconut sambol and a fresh green mallum. Coconut appears in almost every form, from milk to grated flesh to oil.

Special occasions bring their own foods. Kiribath (milk rice) is closely linked with celebrations such as the Sinhala and Tamil New Year in April.$md$,
'documented', '{chicken-rice-curry,vegetable-rice-curry,pol-roti}'),
('tradition',2,'Tamil kitchens','Bold spice blends from the north and east',
$md$Tamil cooking in Sri Lanka has strong regional identities, with **Jaffna** in the north especially known for robust, fiery spice blends and seafood curries.

Steamed staples such as **pittu** and **idiyappam (string hoppers)**, and fried snacks such as **ulundu vadai**, are much-loved Tamil favourites, and many are now eaten across the whole island. Similar dishes are found in South India, reflecting long shared history across the Palk Strait.$md$,
'influence', '{string-hoppers,pittu,ulundu-vadai}'),
('tradition',3,'Sri Lankan Muslim kitchens','Generous tables shaped by Indian Ocean trade',
$md$Sri Lanka's Muslim community has roots that include centuries of Arab and South Indian trading links. Its kitchens are famous for **buriyani**, rich slow-cooked curries and **watalappam**, a spiced coconut and jaggery custard served at Eid and family celebrations.

Dishes such as **babath** (a spiced tripe curry) are much-loved home favourites, often eaten with pittu or string hoppers.$md$,
'influence', '{chicken-biryani,babath-curry-pittu,babath-curry-string-hoppers,watalappam}'),
('tradition',4,'Malay kitchens','A community with its own distinct flavours',
$md$Sri Lankan Malays are descended largely from people brought from the Indonesian archipelago and the Malay peninsula during the Dutch and British colonial periods, as soldiers, workers and political exiles.

The community has kept its own food identity, with dishes such as **nasi goreng**, **pastol** (savoury filled pastries), **Malay pickle (achcharu)** and the dense, slow-stirred sweet **dodol**.$md$,
'documented', '{malay-nasi-goreng,malay-pasthol,malay-dodol}'),

-- Seven influences
('influence',1,'India','The closest neighbour',
$md$Sri Lanka and South India have shared people, languages, religions and ingredients for over two thousand years. Many staples, from rice-flour pancakes and steamed rice cakes to lentil vadai, have close relatives in Kerala and Tamil Nadu. It is often impossible to say which side of the water a dish began on: these are shared traditions rather than simple imports.$md$,
'influence', '{ulundu-vadai,string-hoppers,pittu}'),
('influence',2,'Arabia','Traders of the monsoon routes',
$md$Arab and Persian merchants were sailing to Sri Lanka long before European ships arrived, and many settled. They are part of the ancestry of the island's Muslim community. Rice dishes such as **buriyani** are linked to the wider Muslim world of the Indian Ocean, most likely reaching Sri Lanka via South India; the exact route is debated.$md$,
'debated', '{chicken-biryani}'),
('influence',3,'The Malay world','From Java and the Malay peninsula',
$md$People from the Indonesian archipelago and Malaya came to Sri Lanka mainly under Dutch and later British rule. Their descendants, the Sri Lankan Malays, introduced or popularised dishes such as **nasi goreng**, **satay-style** cooking, **achcharu** pickle and **dodol**. Some sweets claimed by several communities, including watalappam, have origins that are still debated.$md$,
'documented', '{malay-nasi-goreng,malay-dodol,watalappam}'),
('influence',4,'Portugal','Coastal rule, 1505 to 1658',
$md$The Portuguese controlled coastal Sri Lanka for much of the 16th and 17th centuries. Lasting traces include egg-rich sweets and cakes and words such as **paan** for bread (from Portuguese *pão*). Chillies, native to the Americas, are generally thought to have reached the island through trade in this era. **Love cake** is often linked to Portuguese and Burgher baking, though its exact origin is uncertain.$md$,
'influence', '{love-cake}'),
('influence',5,'The Netherlands','The Dutch East India Company, 1658 to 1796',
$md$Dutch rule left a lasting community, the **Burghers**, and some well-known dishes. **Lamprais** takes its name from the Dutch word *lomprijst* ("lump rice"): rice cooked in stock, baked in a banana leaf with curries, frikkadels (meatballs) and sambol. The name has clear Dutch roots, but the dish as eaten today is a Sri Lankan Burgher creation.$md$,
'documented', '{halal-lamprais}'),
('influence',6,'Britain','Tea, bakeries and short eats, 1796 to 1948',
$md$Under British rule, Sri Lanka (then Ceylon) became famous for **tea**, with commercial tea planting taking off from the 1860s. British-era bakeries and tea rooms helped shape the island's love of **short eats** (cutlets, rolls and patties served with tea), each reinvented with Sri Lankan spice. Plantation labour also brought many Tamil workers from South India to the hill country.$md$,
'influence', '{fish-cutlets,mutton-rolls,ceylon-milk-tea,plain-ceylon-tea}'),
('influence',7,'China','From trade fleets to modern restaurant classics',
$md$Chinese fleets visited Sri Lanka in the early 15th century, but China's strongest influence on the menu is much more recent. Sri Lankan Chinese restaurants are widely credited with dishes such as **hot butter cuttlefish** and with popularising wok-fried **devilled** dishes. These are best described as **modern Sri Lankan adaptations** rather than traditional Chinese recipes.$md$,
'modern', '{hot-butter-cuttlefish,devilled-chicken}'),

-- Sri Lankan Muslim home cooking
('home_cooking',1,'Celebrating Sri Lankan Muslim home cooking','Food made to be shared',
$md$In many Sri Lankan Muslim homes, food is about **sharing**. At weddings and gatherings, a large shared platter called a **sahan** is traditionally set between several people, who eat together from the same plate.

Breakfasts of **babath curry with pittu or string hoppers**, Friday family lunches, and Eid tables laid with **buriyani** and **watalappam** are some of the community's best-loved food traditions.

*[Owner: you may want to add, in your own words, what this cooking means to you and your family.]*$md$,
'influence', '{babath-curry-pittu,babath-curry-string-hoppers,chicken-biryani,watalappam,spiced-beef-curry}'),

-- Eight dish spotlights
('dish',1,'Steamed, crumbly, comforting','Pittu',$md$Rice flour and grated coconut, steamed in a cylinder into soft, crumbly logs. Eaten with curry, coconut milk or sambol, and shared across Tamil, Muslim and Sinhala homes.$md$,'influence','{pittu,pittu-coconut-curry}'),
('dish',2,'A Muslim home favourite','Babath curry',$md$A slow-cooked, deeply spiced tripe curry that is a much-loved dish in Sri Lankan Muslim homes, traditionally eaten with pittu or string hoppers.$md$,'influence','{babath-curry-pittu,babath-curry-string-hoppers}'),
('dish',3,'Idiyappam','String hoppers',$md$Delicate nests of steamed rice-flour noodles, pressed by hand. Similar dishes exist in South India; in Sri Lanka they are a breakfast and dinner staple across communities.$md$,'influence','{string-hoppers,babath-curry-string-hoppers}'),
('dish',4,'The sound of the street','Kottu roti',$md$Godamba roti chopped on a hot griddle with vegetables, egg, meat and curry sauce, with the rhythmic clatter of metal blades. A relatively modern street food; stories of exactly where and when it began vary.$md$,'modern','{chicken-kottu-roti,beef-kottu-roti,vegetable-kottu-roti,egg-kottu-roti}'),
('dish',5,'Wrapped in a banana leaf','Lamprais',$md$Rice cooked in stock and baked in a banana leaf with curries, frikkadels and sambol. The name comes from the Dutch *lomprijst*; the dish is a Sri Lankan Burgher creation.$md$,'documented','{halal-lamprais}'),
('dish',6,'The heart of the island','Rice and curry',$md$Not one dish but a whole meal: rice with several curries, sambol and greens, balanced for colour, texture and heat.$md$,'documented','{chicken-rice-curry,beef-rice-curry,vegetable-rice-curry}'),
('dish',7,'A celebration dessert','Watalappam',$md$A silky steamed custard of coconut milk, jaggery, eggs and spices such as cardamom. Closely associated with the Sri Lankan Muslim community and Eid; its earlier origins are debated.$md$,'debated','{watalappam}'),
('dish',8,'Sweet, golden squares','Coconut toffee',$md$Grated coconut cooked with sugar and milk until it sets into soft, fudge-like squares, a favourite at celebrations and with afternoon tea.$md$,'influence','{coconut-toffee}'),

-- Timeline
('timeline',1,null,'Rice, coconut and spice',$md$Irrigated rice farming supports the island's early kingdoms. Coconut and native spices such as true cinnamon become central to the cuisine.$md$,'documented','{}'),
('timeline',2,null,'Neighbours across the water',$md$Continuous exchange with South India shapes shared staples like vadai, string hoppers and pittu.$md$,'influence','{ulundu-vadai,string-hoppers}'),
('timeline',3,null,'The monsoon trade routes',$md$Arab, Persian, Indian and Chinese traders visit Sri Lanka's ports. Muslim trading communities settle, laying the roots of Sri Lankan Muslim cooking.$md$,'documented','{chicken-biryani}'),
('timeline',4,null,'Portuguese coastal rule',$md$Egg-rich sweets, new words for bread and, it is generally thought, the chilli pepper arrive.$md$,'influence','{love-cake}'),
('timeline',5,null,'Dutch rule and the Malay arrivals',$md$The Burgher community emerges and lamprais takes shape. People from the Malay world arrive, bringing dishes such as nasi goreng and dodol.$md$,'documented','{halal-lamprais,malay-nasi-goreng}'),
('timeline',6,null,'British Ceylon and the tea estates',$md$Commercial tea planting begins, short eats and bakeries flourish, and Tamil plantation workers bring their own food traditions to the hills.$md$,'documented','{ceylon-milk-tea,fish-cutlets}'),
('timeline',7,null,'Independent Sri Lanka',$md$Street food such as kottu roti becomes a national favourite, and modern classics such as hot butter cuttlefish, widely credited to Sri Lankan Chinese restaurants, appear.$md$,'modern','{chicken-kottu-roti,hot-butter-cuttlefish}'),
('timeline',8,null,'Sri Lankan kitchens around the world',$md$Sri Lankan families take their recipes to cities around the world, including Glasgow, where Taste of Serendip cooks them today.$md$,'modern','{}');

update public.story_sections set period_label = v.p from (values
 (1,'Ancient times'),(2,'Over 2,000 years'),(3,'From the first millennium CE'),(4,'1505–1658'),(5,'1658–1796'),(6,'1796–1948'),(7,'1948 onwards'),(8,'Today')
) as v(o,p) where kind = 'timeline' and sort_order = v.o;
