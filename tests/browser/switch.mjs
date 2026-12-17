import { chromium } from "playwright";
import { createServer } from "node:https";
import { request } from "node:http";
import assert from "node:assert/strict";

// TLS and DNS are local to the fixture. The browser handles all redirects,
// host-only cookies, form posts and fetches against the real application.
export async function switchWorkspace({ port, central, session, from, to, pem }) {
  const proxy = createServer({ key:pem, cert:pem }, (req,res) => {
    if (![central, from, to].includes(req.headers.host)) {
      res.writeHead(403).end();
      return;
    }
    const upstream = request({ host:"127.0.0.1", port, path:req.url, method:req.method, headers:req.headers }, result => {
      res.writeHead(result.statusCode, result.headers);
      result.pipe(res);
    });
    upstream.on("error",()=>res.writeHead(502).end());
    req.pipe(upstream);
  });
  await new Promise(resolve=>proxy.listen(0,"127.0.0.1",resolve));
  let browser;
  try {
    browser = await chromium.launch({ channel: "chromium", headless: true,
      args:["--no-proxy-server","--host-resolver-rules=MAP *.nodedrop.test 127.0.0.1:"+proxy.address().port+",MAP * ~NOTFOUND"] });
    const page = await browser.newPage({ignoreHTTPSErrors:true});
    page.setDefaultTimeout(15000);
    const pos = session.indexOf("=");
    await page.context().addCookies([{url:"https://"+central+"/",name:session.slice(0,pos),
      value:session.slice(pos+1),httpOnly:true,secure:true,sameSite:"Lax"}]);
    await page.goto("https://"+from+"/workflows");
    const selector = page.getByRole("combobox",{name:"Select a workspace"});
    await selector.click();
    await page.getByRole("option",{name:/Switch fixture/}).click();
    await page.waitForURL("https://"+to+"/workflows");
    await selector.filter({hasText:"Switch fixture"}).waitFor();
    assert.equal(new URL(page.url()).hostname,to);
    console.log("PASS browser workspace switch with central handoff");
  } finally {
    await browser?.close();
    proxy.closeAllConnections();
    proxy.close();
  }
}
