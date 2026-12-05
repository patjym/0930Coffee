0930 Coffee Co. - ordering website (Netlify)

FILES (keep this structure):
  netlify.toml, package.json
  netlify/functions/api.mjs   <- orders, login, passwords, menu prices, reset
  public/index.html, script.js, styles.css, hero.svg
  public/hero.jpg  <- the home page background photo (replace it with another photo of the same name any time)

NETLIFY > Site configuration > Environment variables:
  TOKEN_SECRET     any long random text
  ADMIN_PASSWORD   first admin password (default 1234)   - can be changed later on the dashboard
  STAFF_PASSWORD   first staff password (default staff123)
  RECOVERY_CODE    secret code for the "Forgot password?" screen (keep it private)

PASSWORDS:
  Change your own: Dashboard > Change password.
  Staff forgot it: admin uses Dashboard > Accounts > Set new staff password.
  Admin forgot it: Login > Forgot password? > username + RECOVERY_CODE + new password.
