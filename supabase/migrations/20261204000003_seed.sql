-- Taste of Serendip: initial catalogue and settings.
-- Prices are NULL ("Price to be confirmed"). Descriptions, ingredients, dietary labels and allergens are left
-- for the owner to enter and verify in the admin dashboard. Nothing here is a factual claim about a dish.

insert into public.restaurant_settings (id) values (1) on conflict (id) do nothing;

-- The 14 allergens UK food businesses must declare (Food Information Regulations 2014)
insert into public.allergens (name, sort_order) values
 ('Celery',1),('Cereals containing gluten',2),('Crustaceans',3),('Eggs',4),('Fish',5),('Lupin',6),('Milk',7),
 ('Molluscs',8),('Mustard',9),('Tree nuts',10),('Peanuts',11),('Sesame',12),('Soya',13),('Sulphur dioxide and sulphites',14)
on conflict (name) do nothing;

-- Opening hours start CLOSED until the owner sets them (0 = Sunday)
insert into public.opening_hours (day_of_week, is_closed)
select d, true from generate_series(0,6) d on conflict do nothing;

insert into public.categories (name, slug, sort_order) values
 ('Starters & Short Eats','starters-short-eats',1),
 ('Kottu & Street Food','kottu-street-food',2),
 ('Rice & Curry','rice-curry',3),
 ('Sri Lankan Muslim & Malay Specials','muslim-malay-specials',4),
 ('Roti & Hoppers','roti-hoppers',5),
 ('Desserts','desserts',6),
 ('Drinks','drinks',7)
on conflict (slug) do nothing;

with c as (select id, slug from public.categories)
insert into public.menu_items (category_id, name, slug, sort_order, is_featured)
select c.id, v.name, v.slug, v.ord, v.feat from (values
 ('starters-short-eats','Sri Lankan Mutton Rolls','mutton-rolls',1,true),
 ('starters-short-eats','Vegetable Rolls','vegetable-rolls',2,false),
 ('starters-short-eats','Ulundu Vadai','ulundu-vadai',3,false),
 ('starters-short-eats','Sri Lankan Fish Cutlets','fish-cutlets',4,false),
 ('starters-short-eats','Malay Pasthol','malay-pasthol',5,false),
 ('starters-short-eats','Hot Butter Cuttlefish','hot-butter-cuttlefish',6,true),
 ('starters-short-eats','Devilled Chicken','devilled-chicken',7,false),
 ('kottu-street-food','Chicken Kottu Roti','chicken-kottu-roti',1,true),
 ('kottu-street-food','Beef Kottu Roti','beef-kottu-roti',2,false),
 ('kottu-street-food','Vegetable Kottu Roti','vegetable-kottu-roti',3,false),
 ('kottu-street-food','Egg Kottu Roti','egg-kottu-roti',4,false),
 ('rice-curry','Sri Lankan Chicken Rice & Curry','chicken-rice-curry',1,true),
 ('rice-curry','Sri Lankan Beef Rice & Curry','beef-rice-curry',2,false),
 ('rice-curry','Vegetable Rice & Curry','vegetable-rice-curry',3,false),
 ('rice-curry','Sri Lankan Chicken Biryani','chicken-biryani',4,true),
 ('rice-curry','Malay Nasi Goreng','malay-nasi-goreng',5,false),
 ('rice-curry','Halal Lamprais','halal-lamprais',6,false),
 ('muslim-malay-specials','Babath Curry with Pittu','babath-curry-pittu',1,false),
 ('muslim-malay-specials','Babath Curry with String Hoppers','babath-curry-string-hoppers',2,false),
 ('muslim-malay-specials','Sri Lankan Spiced Beef Curry','spiced-beef-curry',3,false),
 ('muslim-malay-specials','Sri Lankan Chicken Curry','chicken-curry',4,false),
 ('muslim-malay-specials','Pittu with Coconut and Curry','pittu-coconut-curry',5,false),
 ('roti-hoppers','String Hoppers (Idiyappam)','string-hoppers',1,true),
 ('roti-hoppers','Pol Roti','pol-roti',2,false),
 ('roti-hoppers','Egg Roti','egg-roti',3,false),
 ('roti-hoppers','Godamba Roti','godamba-roti',4,false),
 ('roti-hoppers','Pittu','pittu',5,false),
 ('desserts','Watalappam','watalappam',1,true),
 ('desserts','Coconut Toffee','coconut-toffee',2,false),
 ('desserts','Bibikkan','bibikkan',3,false),
 ('desserts','Sri Lankan Love Cake','love-cake',4,false),
 ('desserts','Malay Dodol','malay-dodol',5,false),
 ('drinks','Ceylon Milk Tea','ceylon-milk-tea',1,false),
 ('drinks','Plain Ceylon Tea','plain-ceylon-tea',2,false),
 ('drinks','Ginger Tea','ginger-tea',3,false),
 ('drinks','Faluda','faluda',4,false),
 ('drinks','Fresh Lime Juice','fresh-lime-juice',5,false)
) as v(cat, name, slug, ord, feat)
join c on c.slug = v.cat
on conflict (slug) do nothing;

-- Editable content pages (drafts for the owner to review; not legal advice)
insert into public.site_pages (slug, title, body) values
('our-story','Our Story',
$md$Taste of Serendip was created to share the food of Sri Lanka with Glasgow.

Sri Lanka is one island with many cultures. Our menu brings together dishes from Sinhala, Tamil, Sri Lankan Muslim and Malay kitchens, cooked fresh to order in our kitchen and ready for collection or local delivery.

*[Owner: add your own story here: who you are, where your recipes come from and why you started Taste of Serendip.]*$md$),
('heritage','Sri Lankan Food Heritage',
$md$Sri Lanka sits on old Indian Ocean trade routes, and its food reflects centuries of people arriving, trading and settling.

**Many communities, one table.** Sinhala, Tamil, Sri Lankan Muslim and Malay families each have their own dishes and ways of cooking, and many favourites are shared by everyone on the island.

**Influences from across the world.** Indian, Arab, Portuguese, Dutch, British and Chinese contact all left their mark: in spices, baking, sweets, and dishes now thought of as completely Sri Lankan.

**Rice and curry.** A typical meal is rice served with several curries and sides, rather than a single main dish.

*[Owner: please review this page and add the stories behind your own dishes before publishing.]*$md$),
('allergens','Allergen Information',
$md$Your safety matters to us. Allergen information for every dish is shown on the menu and at checkout, and is printed on your order.

**Before you order:** if you have a food allergy or intolerance, please check each dish's allergen list and contact us before ordering if you have any questions.

**Cross-contamination:** our kitchen handles all 14 major allergens. While we take care, we cannot guarantee that any dish is completely free from allergens.

**On delivery or collection:** allergen information for your items is available on your order confirmation, and you can ask the person handing over your order.

Contact us: *[Owner: add phone / email]*$md$),
('privacy','Privacy Policy',
$md$**DRAFT: review before publishing. This is a template, not legal advice.**

*[Business legal name]* ("we") operates Taste of Serendip. This policy explains how we use your personal information.

**What we collect:** your name, email, phone number, delivery address, order details and any notes you provide. Card payments are processed by Stripe; we never see or store your card details.

**Why we use it:** to prepare and deliver your order, contact you about it, handle refunds and meet legal and accounting obligations. If you opt in, we will send you our newsletter; you can unsubscribe at any time.

**Who we share it with:** Stripe (payments), our email provider (order confirmations) and our hosting and database providers, only as needed to run our service.

**How long we keep it:** order records are kept for as long as required for accounting and tax purposes.

**Your rights:** under UK GDPR you can ask to see, correct or delete your data, or object to how we use it. Contact *[email]*. You can also complain to the Information Commissioner's Office (ico.org.uk).$md$),
('terms','Terms & Conditions',
$md$**DRAFT: review before publishing. This is a template, not legal advice.**

These terms apply to orders placed with Taste of Serendip, operated by *[Business legal name, address]*.

1. **Orders:** an order is accepted when you receive our confirmation. We may decline or cancel an order (with a full refund) if an item becomes unavailable or we cannot fulfil it.
2. **Prices:** prices are shown in GBP and include any applicable taxes. Delivery charges are shown before you pay.
3. **Allergens:** please read the allergen information before ordering. Tell us about allergies before you order.
4. **Delivery and collection:** times are estimates. Delivery is only available within our delivery area.
5. **Payment:** card payments are processed securely by Stripe.
6. **Complaints:** contact us at *[email/phone]* as soon as possible if there is a problem with your order.$md$),
('refunds','Refund and Cancellation Policy',
$md$**DRAFT: review before publishing. This is a template, not legal advice.**

**Cancelling:** because food is prepared to order, you can cancel free of charge until we start preparing your order. Contact us by phone as soon as possible.

**Problems with your order:** if something is missing, incorrect or not of satisfactory quality, contact us within *[24 hours]* with your order number and, where possible, a photo. We will offer a replacement or a full or partial refund.

**Refunds:** refunds are made to the original payment card and usually appear within 5–10 working days.

**If we cancel:** if we have to cancel your order, you will receive a full refund.$md$),
('delivery-policy','Delivery Policy',
$md$We deliver to selected Glasgow postcodes only. Enter your postcode at checkout to see whether we deliver to you and what the delivery charge is.

If we do not deliver to your area, you are welcome to collect your order from us.

Delivery times are estimates and may be affected by weather or traffic. Please make sure someone is available to receive the order.$md$),
('collection-policy','Collection Policy',
$md$Choose a collection time at checkout. Please bring your order number when you collect.

If you are going to be late, please call us so we can keep your food at its best.$md$)
on conflict (slug) do nothing;
