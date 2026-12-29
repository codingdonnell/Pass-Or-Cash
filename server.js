const express = require('express');
const path = require('path');
const { createCheckoutSession } = require('./stripe/checkout');

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'pass.html')));
app.use(express.static(path.join(__dirname), { index: false }));

app.post('/api/create-checkout-session', createCheckoutSession);

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
