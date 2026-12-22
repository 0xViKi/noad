/**
 * NoAd's skip page (Chromium, `$urlskip`): DNR sent a tracking redirect here
 * instead of loading it. The background says where the link goes; the page
 * replaces itself with that address (no history entry for this page).
 */
import { createRpcClient, getExtensionApi } from '@noad/browser-adapters';

const rpc = createRpcClient(getExtensionApi());

function fail(original: string | null): void {
  document.getElementById('status')!.hidden = true;
  document.getElementById('failed')!.hidden = false;
  if (original !== null) {
    document.getElementById('original')!.textContent = original;
    document.getElementById('original-row')!.hidden = false;
  }
  document.getElementById('back')!.addEventListener('click', () => history.back());
}

rpc.call('urlskip.resolve').then(
  (r) => {
    // Only web addresses: the background checked, and this checks again.
    if (r.go !== null && /^https?:\/\//i.test(r.go)) location.replace(r.go);
    else fail(r.original);
  },
  () => fail(null),
);
