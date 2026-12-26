import { expect, test } from './fixtures';

// Serveur à part : la page Contact est modifiée.
test.use({ isolate: 'fenetre' });

test('formulaire dans une fenêtre, avec et sans JavaScript', async ({ admin, ready, problems, browser }) => {
  await admin.goto(`${ready.url}/admin/pages`);
  await admin.getByRole('link', { name: 'Contact', exact: true }).click();
  const canvas = admin.frameLocator('iframe');
  await canvas.locator('.ol-b-form').click();
  await admin.getByLabel('Affichage', { exact: true }).selectOption('button');
  await admin.getByLabel('Texte du bouton ou du lien').fill('Écrivez-nous');
  await expect(canvas.getByRole('button', { name: 'Écrivez-nous' })).toBeVisible();
  await expect(canvas.locator('.ol-form')).toHaveCount(0);
  await admin.getByRole('button', { name: 'Publier' }).click();
  await expect(admin.getByText('Page publiée')).toBeVisible();

  const visit = async (width: number) => {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => problems.push(e.message));
    await p.goto(`${ready.url}/contact`);
    const trigger = p.getByRole('button', { name: 'Écrivez-nous' });
    const dialog = p.getByRole('dialog', { name: 'Écrivez-nous' });
    await expect(dialog).toBeHidden();
    await trigger.click();
    await expect(dialog).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await p.getByRole('button', { name: 'Fermer' }).click();
    await expect(dialog).toBeHidden();
    await trigger.click();
    await p.mouse.click(5, 5);
    await expect(dialog).toBeHidden();
    await trigger.click();
    await p.getByLabel('Nom').fill('Fenêtre');
    await p.getByLabel('Courriel').fill('visiteur@test.ca');
    await p.getByLabel('Message').fill('Bonjour');
    await p.getByRole('button', { name: 'Envoyer le message' }).click();
    await expect(dialog.getByText('Merci, votre message a bien été envoyé.')).toBeVisible();
    // Retour d'un envoi classique : la fenêtre s'ouvre sur le message.
    await p.goto(`${ready.url}/contact?envoye=form-contact`);
    await expect(dialog).toBeVisible();
    await ctx.close();
  };
  await visit(1280);
  await visit(360);

  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const p = await ctx.newPage();
  await p.goto(`${ready.url}/contact`);
  await expect(p.getByRole('button', { name: 'Écrivez-nous' })).toBeHidden();
  await p.getByLabel('Nom').fill('Sans script');
  await p.getByLabel('Courriel').fill('visiteur@test.ca');
  await p.getByLabel('Message').fill('Bonjour');
  await p.getByRole('button', { name: 'Envoyer le message' }).click();
  await expect(p.getByText('Merci, votre message a bien été envoyé.')).toBeVisible();
  await ctx.close();
  expect(problems).toEqual([]);
});
