// Privacy policy and terms of service. If the store starts doing something new with
// people's information, change the words here and the date below.
const { html } = require('./html');
const UPDATED = 'December 29, 2026';

const contact = (s) => s.contact_email
  ? html`email <a href="mailto:${s.contact_email}">${s.contact_email}</a>`
  : html`reply to your payment receipt`;

const privacy = (s) => html`<div class="wrap narrow page legal"><h1>Privacy policy</h1><p class="fine">In effect from ${UPDATED}</p>
<p>${s.store_name} is a small online garage sale in Silverton, Oregon. We collect only what we need to sell you something and get it to you. We don’t sell your information, show ads, or follow you around the web.</p>
<h2>What we collect</h2>
<ul><li><b>When you order:</b> your name, email, what you bought and what you paid. If we’re mailing it, your address. If you choose to give them, your phone number and a note.</li>
<li><b>When you use the site:</b> your internet address, used to stop password guessing and fake orders. We clear these out regularly, usually within hours. Our hosting company also keeps its own logs for a time.</li></ul>
<p>We never see your card or bank details. You pay on Stripe’s or PayPal’s website, not here.</p>
<h2>Cookies</h2>
<p>We use one cookie for shoppers. It remembers what’s in your cart for up to 14 days. The owner’s login uses another. There are no advertising or analytics cookies.</p>
<h2>How we use it</h2>
<p>To hold your items, match your payment, mail or hand over your order, answer you, handle problems, keep sales records and prevent fraud. We don’t send marketing emails.</p>
<h2>Who else handles it</h2>
<ul><li><b>Stripe or PayPal</b>, whichever you choose, takes your payment under its own privacy policy, and tells us who paid. We send Stripe your email and what you’re buying. These companies may use their own cookies on their own pages.</li>
<li><b>USPS</b> gets your name and address, and may get your email, to deliver and track your box. We may buy the label through <b>Shippo</b>, a shipping company, which then gets your name and address too.</li>
<li><b>Our website and database hosts</b> store the site and its orders for us.</li>
<li><b>Authorities</b>, if the law requires it.</li></ul>
<p>We use an AI service to help describe items from photos of the items. Your order details are not sent to it.</p>
<h2>How long we keep it</h2>
<p>We keep order details as long as we need them for the sale, returns, taxes and records. You can ask us to erase them sooner.</p>
<h2>Your choices</h2>
<p>To see, correct or erase your information, ${contact(s)}. Include your order number so we know it’s you. If we have to keep something, such as a sales record, we’ll tell you.</p>
<h2>Do Not Track</h2>
<p>We don’t track you across other websites, and we don’t let others do it here. So the site works the same whether or not your browser sends a “Do Not Track” or similar signal.</p>
<h2>Children</h2>
<p>This store is for adults. We don’t knowingly collect information from children under 13. If you think a child has given us some, ${contact(s)} and we’ll delete it.</p>
<h2>Safety</h2>
<p>The site uses an encrypted connection, and only the owner can see orders. No website can promise perfect security.</p>
<h2>Changes</h2>
<p>If this policy changes, we’ll post the new one here with a new date. See also our <a href="/terms">terms of service</a>.</p></div>`;

const terms = (s) => html`<div class="wrap narrow page legal"><h1>Terms of service</h1><p class="fine">In effect from ${UPDATED}</p>
<p>These terms are the agreement between you and ${s.store_name}, a garage sale in Silverton, Oregon. By placing an order, you agree to them. You need to be 18 or older to order.</p>
<h2>What we sell</h2>
<p>Everything is secondhand, and most items are one of a kind. We describe each item and its flaws as honestly as we can. Colors can look different on your screen. Descriptions may be drafted with AI and are checked by the owner. If an item says “untested”, we don’t know whether it works.</p>
<p>Before using an older item, especially anything for children or anything electrical, check it over and look for recalls at <a href="https://www.cpsc.gov/Recalls" rel="noopener noreferrer">cpsc.gov</a>.</p>
<h2>Orders and payment</h2>
<ul><li>Checking out puts your items on hold. The sale is final on our side once we confirm your payment.</li>
<li>Pay the full amount by card or PayPal. With PayPal, put your order number in the note. If you don’t pay within a day, we may cancel the order and put the items back on sale.</li>
<li>If we made an obvious mistake in a price or listing, or can’t supply an item, we may cancel the order. We’ll refund everything you paid for it.</li></ul>
<h2>Shipping</h2>
<p>We mail within the United States by USPS. We’ll ship within 30 days of your payment. If we can’t, we’ll tell you, and you can choose to wait or cancel for a full refund. Delivery times after that are up to USPS. If your box is lost or arrives damaged, tell us and keep the packaging so we can help sort it out.</p>
<h2>Pickup</h2>
<p>Pickup in Silverton is free. We’ll agree on a time and place by email. If you haven’t collected a paid order within 30 days and we can’t reach you, we may cancel it and refund you.</p>
<h2>Returns</h2>
<p class="keep">${s.returns_info}</p>
<p>You may also have rights under your card company’s or PayPal’s own buyer protection rules.</p>
<h2>What we don’t promise</h2>
<p>Apart from our description of the item and the returns promise above, items are sold “as is”, without other warranties, as far as the law allows. As far as the law allows, the most we owe you for a problem with an order is what you paid for it, including shipping. Nothing here takes away rights the law gives you that can’t be waived.</p>
<h2>Using the site</h2>
<p>Please don’t place fake orders, try to break into the site, or copy our photos and logo to pass off as your own. We may refuse or cancel orders that look fraudulent.</p>
<h2>The law that applies</h2>
<p>Oregon law applies to these terms. If something goes wrong, please talk to us first: ${contact(s)}. Most things can be fixed that way.</p>
<h2>Changes</h2>
<p>We may update these terms. The ones posted when you order are the ones that apply to that order. See also our <a href="/privacy">privacy policy</a>.</p></div>`;

module.exports = { privacy, terms };
