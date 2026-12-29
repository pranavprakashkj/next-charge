// The page shown when an address doesn't exist, or when the app can't start.
const sign = (code, big, small) => `<div class="stone sign" aria-hidden="true"><span class="code">${code}</span><b>You are here</b><span class="num">${big}</span><span class="unit">${small}</span></div>`
const view = (stone, title, text, button) => `<div class="oops">${stone}<div class="road-end" aria-hidden="true"></div><h1>${title}</h1><p>${text}</p>${button}</div>`
export const LOST = view(sign('404', '0 km', 'to anywhere'), 'You’ve run out of road', 'This page isn’t on our map. There’s no charger here either, just a cow who refuses to move.', '<a class="primary" href="/">Back to the start</a>')
export const BROKEN = view(sign('OOPS', '0%', 'battery left'), 'We ran flat', 'Yes, the charging app needs a charge. Give it a moment, then try again.', '<button class="primary" onclick="location.reload()">Try again</button><p><a href="/">Start over</a></p>')
