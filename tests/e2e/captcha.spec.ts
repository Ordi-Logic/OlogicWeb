import { expect, test } from './fixtures';

// Serveur à part : la connexion de ce test ne compte pas dans la limite des autres.
test.use({ isolate: 'captcha' });

test('formulaire avec captcha', async ({ admin, ready, browser }) => {
  await admin.goto(`${ready.url}/admin/formulaires/form-contact`);
  await admin.getByLabel('Bloquer les envois automatiques (captcha)').check();
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Formulaire enregistré')).toBeVisible();

  for (const js of [true, false]) {
    const ctx = await browser.newContext({ javaScriptEnabled: js });
    const p = await ctx.newPage();
    await p.goto(`${ready.url}/contact`);
    if (js) {
      await p.getByLabel('Nom').fill('Avec captcha');
      await p.getByLabel('Courriel').fill('visiteur@test.ca');
      await p.getByLabel('Message').fill('Bonjour');
      await p.getByRole('button', { name: 'Envoyer le message' }).click();
      await expect(p.getByText('Merci, votre message a bien été envoyé.')).toBeVisible();
      await expect(p.getByText('Ce formulaire nécessite JavaScript.')).toBeHidden();
    } else await expect(p.getByText('Ce formulaire nécessite JavaScript.')).toBeVisible();
    await ctx.close();
  }
});
