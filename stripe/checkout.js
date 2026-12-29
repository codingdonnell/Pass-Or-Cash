const config = require('./config');
const stripe = require('stripe')(config.stripeSecretKey);

async function createCheckoutSession(req, res) {
  try {
    if (!config.stripePriceId) {
      return res.status(500).json({
        error: 'STRIPE_PRICE_ID is not configured.'
      });
    }

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [{
        price: config.stripePriceId,
        quantity: 1
      }],
      success_url: `${baseUrl}/pass.html?checkout=success`,
      cancel_url: `${baseUrl}/pass.html?checkout=canceled`
    });

    return res.json({
      sessionId: session.id,
      publicKey: config.stripePublicKey
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}

module.exports = { createCheckoutSession };
