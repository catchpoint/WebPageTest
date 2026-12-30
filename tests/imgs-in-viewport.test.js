// With playwright-core and its Chromium installed, run node --test tests/imgs-in-viewport.test.js
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { chromium } = require("playwright-core");

const metric = readFileSync(
  __dirname + "/../www/settings/custom_metrics/imgs-in-viewport.js",
  "utf8"
);

test("imgs-in-viewport", async (t) => {
  const browser = await chromium.launch({
    args: ["--use-mock-keychain", "--password-store=basic"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 640 } });

  async function collect(html, extraStyle = "") {
    await page.setContent(`<!doctype html>
      <style>
        body { margin: 0 }
        div { width: 100px; height: 60px }
        img { display: block; width: 100px; height: 60px; flex: none }
        ${extraStyle}
      </style>${html}`);
    return page.evaluate((source) => {
      const rows = new Function(source)();
      return rows.map(({ src, loading }) => [src, loading]);
    }, metric);
  }

  for (const clip of [
    "overflow: hidden",
    "overflow: clip",
    "clip-path: inset(0)",
  ]) {
    await t.test(`clipped gallery with ${clip}`, async () => {
      const slides = Array.from(
        { length: 15 },
        (_, i) => `<img src="${i}.png" loading="lazy">`
      );
      const rows = await collect(`
        <div style="${clip}">
          <div style="display: flex">${slides.join("")}</div>
        </div>`);
      assert.deepEqual(rows, [["0.png", "lazy"]]);
    });
  }

  await t.test("checks each copy before grouping by URL", async () => {
    const rows = await collect(`
      <img src="first.png" loading="eager">
      <div style="overflow: hidden; transform: scale(0.5)">
        <img src="first.png" loading="lazy" style="transform: translateX(100px)">
      </div>
      <div style="clip-path: inset(50%)"><img src="second.png" loading="eager"></div>
      <img src="second.png" loading="lazy">`);
    assert.deepEqual(rows, [
      ["first.png", "eager"],
      ["second.png", "lazy"],
    ]);
  });

  await t.test("keeps partially visible images", async () => {
    const rows = await collect(`
      <div style="overflow: hidden">
        <img src="edge.png" loading="lazy" style="transform: translateX(99px)">
      </div>
      <div style="clip-path: inset(0 70% 0 29%)"><img src="sliver.png"></div>
      <img src="hidden.png" loading="lazy" style="clip-path: circle(0)">`);
    assert.deepEqual(rows, [
      ["edge.png", "lazy"],
      ["sliver.png", null],
    ]);
  });

  await t.test("checks all viewport edges and fixed images", async () => {
    const rows = await collect(`
      <img src="left.png" style="position: fixed; right: 100%">
      <img src="below.png" style="position: fixed; top: 100%">
      <img src="right.png" style="position: fixed; left: 100%">
      <img src="above.png" style="position: fixed; bottom: 100%">
      <div style="overflow: hidden">
        <img src="hero.png" loading="lazy" style="position: fixed; top: 100px">
      </div>`);
    assert.deepEqual(rows, [["hero.png", "lazy"]]);
  });

  await t.test(
    "keeps absolute hero under html, body overflow-x: hidden unless body is its containing block",
    async () => {
      const staticBody = await collect(
        `<header style="height: 50px"></header>
        <div style="position: absolute; top: 50px; left: 0">
          <img src="hero.png" loading="lazy">
        </div>
        <img src="direct.png" loading="lazy" style="position: absolute; top: 10px; left: 0">`,
        "html, body { overflow-x: hidden }"
      );
      assert.deepEqual(staticBody, [
        ["hero.png", "lazy"],
        ["direct.png", "lazy"],
      ]);

      const relativeBody = await collect(
        `<div style="position: absolute; top: 10px; left: 0">
          <img src="inside.png" loading="lazy">
        </div>
        <div style="position: absolute; top: 60px; left: 0">
          <img src="clipped.png" loading="lazy">
        </div>`,
        "html, body { overflow-x: hidden } body { position: relative; height: 50px }"
      );
      assert.deepEqual(relativeBody, [["inside.png", "lazy"]]);

      const transformedBody = await collect(
        `<div style="position: absolute; top: 60px; left: 0">
          <img src="tf-clipped.png" loading="lazy">
        </div>`,
        "html, body { overflow-x: hidden } body { transform: translateZ(0); height: 50px }"
      );
      assert.deepEqual(transformedBody, []);
    }
  );

  await t.test(
    "excludes images hidden in closed details accordions",
    async () => {
      const rows = await collect(`
      <details>
        <summary><img src="summary.png" loading="lazy" style="width: 10px; height: 10px"></summary>
        <img src="closed.png" loading="lazy">
      </details>
      <details open>
        <summary>Open</summary>
        <img src="open.png" loading="lazy">
      </details>
      <div style="content-visibility: hidden">
        <img src="cv-hidden.png" loading="lazy">
      </div>`);
      assert.deepEqual(rows, [
        ["summary.png", "lazy"],
        ["open.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "clips contain: paint/content/strict, legacy clip: rect(), and Shadow DOM carousels",
    async () => {
      for (const contain of ["paint", "content", "strict"]) {
        const rows = await collect(`
          <div style="contain: ${contain}">
            <div style="display: flex">
              <img src="visible-${contain}.png" loading="eager">
              <img src="clipped-${contain}.png" loading="lazy">
            </div>
          </div>`);
        assert.deepEqual(rows, [[`visible-${contain}.png`, "eager"]]);
      }

      const legacyRows = await collect(`
        <div style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0)">
          <img src="sr-only.png" loading="lazy">
        </div>
        <div style="position: static; clip: rect(0, 0, 0, 0)">
          <img src="static-clip.png" loading="lazy">
        </div>`);
      assert.deepEqual(legacyRows, [["static-clip.png", "lazy"]]);

      const shadowRows = await collect(`
        <div id="carousel">
          <img src="slide0.png" loading="eager">
          <img src="slide1.png" loading="lazy">
        </div>
        <div id="abs-host">
          <img src="shadow-abs-clipped.png" loading="lazy" style="position: absolute; top: 0; left: 150px">
        </div>
        <script>
          document.getElementById("carousel").attachShadow({ mode: "open" }).innerHTML =
            '<div style="width: 100px; height: 60px; overflow: hidden"><div style="display: flex"><slot></slot></div></div>';
          document.getElementById("abs-host").attachShadow({ mode: "open" }).innerHTML =
            '<div style="position: relative; width: 100px; height: 60px; overflow: hidden"><slot></slot></div>';
        </script>`);
      assert.deepEqual(shadowRows, [["slide0.png", "eager"]]);
    }
  );

  await t.test(
    "handles sub-1px hit tests, SVG foreignObject, and overflow-clip-margin",
    async () => {
      const oobRows = await collect(`
        <div style="position: relative; clip-path: circle(40px at 50px 30px)">
          <img src="oob.png" loading="lazy" style="position: absolute; left: 9.6px; top: 0; width: 0.4px; height: 60px; pointer-events: none">
        </div>`);
      assert.deepEqual(oobRows, []);

      const svgRows = await collect(`
        <svg style="display: block; width: 100px; height: 60px">
          <foreignObject width="300" height="60">
            <img src="svg-visible.png" loading="lazy">
          </foreignObject>
        </svg>
        <svg style="display: block; width: 100px; height: 60px">
          <foreignObject width="300" height="60">
            <img src="svg-clipped.png" loading="lazy" style="margin-left: 150px">
          </foreignObject>
        </svg>`);
      assert.deepEqual(svgRows, [["svg-visible.png", "lazy"]]);

      const marginRows = await collect(`
        <div style="width: 0; height: 60px; overflow: clip; overflow-clip-margin: 20px">
          <img src="zero-width-margin.png" loading="lazy" style="width: 20px">
        </div>
        <div style="width: 100px; height: 60px; border: 15px solid transparent; overflow: clip; overflow-clip-margin: border-box">
          <img src="border-box-margin.png" loading="lazy" style="width: 20px; margin-left: 100px">
        </div>
        <div style="width: 100px; height: 60px; padding: 20px; box-sizing: border-box; overflow: clip; overflow-clip-margin: content-box 10px">
          <img src="content-box-10.png" loading="lazy" style="width: 20px; margin-left: 65px">
        </div>
        <div style="width: 100px; height: 60px; padding: 20px; box-sizing: border-box; overflow: clip; overflow-clip-margin: content-box">
          <img src="content-box-clipped.png" loading="lazy" style="width: 20px; margin-left: 65px">
        </div>`);
      assert.deepEqual(marginRows, [
        ["zero-width-margin.png", "lazy"],
        ["border-box-margin.png", "lazy"],
        ["content-box-10.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "handles DOM-clobbering forms, images, and iframes without hanging or throwing",
    async () => {
      const singleFormHost = await collect(`
        <form name="host"></form>
        <img src="single-form-host.png" loading="lazy">`);
      assert.deepEqual(singleFormHost, [["single-form-host.png", "lazy"]]);

      const imgHost = await collect(`
        <img name="host" src="img-host.png" loading="lazy">`);
      assert.deepEqual(imgHost, [["img-host.png", "lazy"]]);

      const multiFormHost = await collect(`
        <form name="host"></form>
        <form name="host"></form>
        <img src="multi-form-host.png" loading="lazy">`);
      assert.deepEqual(multiFormHost, [["multi-form-host.png", "lazy"]]);

      const iframeHost = await collect(`
        <iframe name="host"></iframe>
        <img src="iframe-host.png" loading="lazy">`);
      assert.deepEqual(iframeHost, [["iframe-host.png", "lazy"]]);

      const clobberedForm = await collect(`
        <form>
          <fieldset name="parentElement"></fieldset>
          <img src="fieldset-parent.png" loading="lazy">
        </form>
        <form>
          <input type="hidden" name="parentElement">
          <input type="hidden" name="assignedSlot">
          <input type="hidden" name="parentNode">
          <img src="input-traversal.png" loading="lazy">
        </form>
        <form style="width: 100px; height: 60px; overflow: hidden">
          <input type="hidden" name="offsetWidth">
          <input type="hidden" name="offsetHeight">
          <input type="hidden" name="clientWidth">
          <input type="hidden" name="clientHeight">
          <input type="hidden" name="clientLeft">
          <input type="hidden" name="clientTop">
          <input type="hidden" name="getBoundingClientRect">
          <img src="form-clipped.png" loading="lazy" style="margin-left: 150px">
        </form>
        <form style="width: 100px; height: 60px; clip-path: circle(40px at 50px 30px)">
          <input type="hidden" name="getRootNode">
          <img src="form-clip-path.png" loading="lazy" style="pointer-events: none">
        </form>`);
      assert.deepEqual(clobberedForm, [
        ["fieldset-parent.png", "lazy"],
        ["input-traversal.png", "lazy"],
        ["form-clip-path.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "clips default inline SVG and foreignObject without falsely clipping SVG groups",
    async () => {
      const rows = await collect(`
        <svg width="100" height="60">
          <foreignObject width="300" height="60">
            <img src="inline-svg-visible.png" loading="lazy">
          </foreignObject>
        </svg>
        <svg width="100" height="60">
          <foreignObject width="300" height="60">
            <img src="inline-svg-clipped.png" loading="lazy" style="margin-left: 150px">
          </foreignObject>
        </svg>
        <svg style="display: block; width: 300px; height: 60px">
          <foreignObject width="100" height="60" style="overflow: hidden">
            <img src="fo-overflow-clipped.png" loading="lazy" style="margin-left: 150px">
          </foreignObject>
        </svg>
        <svg width="300" height="60">
          <g style="overflow: hidden">
            <foreignObject width="100" height="60" style="overflow: visible">
              <img src="svg-g-visible.png" loading="lazy" style="margin-left: 150px">
            </foreignObject>
          </g>
        </svg>`);
      assert.deepEqual(rows, [
        ["inline-svg-visible.png", "lazy"],
        ["svg-g-visible.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "keeps visible images under inline content-visibility, display: contents opacity, and visibility-overridden clip-path",
    async () => {
      const rows = await collect(`
        <span style="display: inline; content-visibility: hidden">
          <img src="inline-cv.png" loading="lazy" style="display: inline">
        </span>
        <img src="self-cv-hidden.png" loading="lazy" style="display: inline; content-visibility: hidden">
        <span style="display: inline; opacity: 0">
          <img src="inline-opacity-0.png" loading="lazy" style="display: inline">
        </span>
        <div style="display: contents; opacity: 0">
          <img src="contents-opacity-0.png" loading="lazy">
        </div>
        <div style="display: contents; visibility: hidden">
          <img src="contents-vis-hidden.png" loading="lazy">
        </div>
        <div style="visibility: hidden; clip-path: circle(40px at 50px 30px)">
          <img src="vis-override-pe-none.png" loading="lazy" style="visibility: visible; pointer-events: none">
        </div>
        <div style="visibility: hidden; clip-path: circle(0)">
          <img src="vis-override-clipped.png" loading="lazy" style="visibility: visible">
        </div>`);
      assert.deepEqual(rows, [
        ["inline-cv.png", "lazy"],
        ["contents-opacity-0.png", "lazy"],
        ["vis-override-pe-none.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "handles inline filter fixed containing blocks and html contain: paint",
    async () => {
      const inlineCbRows = await collect(`
        <div style="overflow: hidden">
          <span style="display: inline; filter: contrast(1)">
            <img src="inline-filter-fixed.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
          </span>
        </div>
        <div style="overflow: hidden">
          <span style="display: inline; backdrop-filter: blur(1px)">
            <img src="inline-backdrop-fixed.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
          </span>
        </div>
        <div style="overflow: hidden">
          <span style="display: inline; will-change: filter">
            <img src="inline-wc-filter-fixed.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
          </span>
        </div>
        <div style="overflow: hidden">
          <span style="display: inline; transform: translateZ(0)">
            <img src="inline-transform-fixed.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
          </span>
        </div>`);
      assert.deepEqual(inlineCbRows, [["inline-transform-fixed.png", "lazy"]]);

      const htmlContainRows = await collect(
        `<img src="html-contain-visible.png" loading="lazy" style="width: 50px; height: 40px">
        <img src="html-contain-clipped.png" loading="lazy" style="margin-left: 150px">`,
        "html { contain: paint; width: 100px; height: 50px }"
      );
      assert.deepEqual(htmlContainRows, [["html-contain-visible.png", "lazy"]]);

      const htmlOverflowRows = await collect(
        `<img src="html-overflow-visible.png" loading="lazy" style="margin-left: 150px">`,
        "html { overflow: hidden; width: 100px; height: 50px }"
      );
      assert.deepEqual(htmlOverflowRows, [
        ["html-overflow-visible.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "handles Document.prototype DOM clobbering across documentElement, body, elementsFromPoint, and querySelectorAll",
    async () => {
      const multiFormDocEl = await collect(
        `<form name="documentElement"></form>
        <form name="documentElement"></form>
        <img src="multi-form-docel.png" loading="lazy">`,
        "body { overflow: hidden }"
      );
      assert.deepEqual(multiFormDocEl, [["multi-form-docel.png", "lazy"]]);

      const iframeDocEl = await collect(
        `<iframe name="documentElement"></iframe>
        <img src="iframe-docel.png" loading="lazy">`,
        "body { overflow: hidden }"
      );
      assert.deepEqual(iframeDocEl, [["iframe-docel.png", "lazy"]]);

      for (const clobber of [
        '<form name="elementsFromPoint"></form>',
        '<iframe name="elementsFromPoint"></iframe>',
        '<img name="elementsFromPoint" src="clobber-img.png" style="width: 1px; height: 1px; position: fixed; left: -10px">',
      ]) {
        const rows = await collect(`
          ${clobber}
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="efp-visible.png" loading="lazy">
          </div>
          <div style="clip-path: circle(0)">
            <img src="efp-clipped.png" loading="lazy">
          </div>`);
        assert.deepEqual(rows, [["efp-visible.png", "lazy"]]);
      }

      const qsaClobber = await collect(`
        <form name="querySelectorAll"></form>
        <img src="qsa-visible.png" loading="lazy">`);
      assert.deepEqual(qsaClobber, [["qsa-visible.png", "lazy"]]);

      const bodyPropStyle =
        "html { overflow: visible } body { overflow: hidden; height: 50px; padding-top: 1px }";
      const imgNamedBody = await collect(
        `<img name="body" src="img-named-body.png" loading="lazy" style="margin-top: 80px">`,
        bodyPropStyle
      );
      assert.deepEqual(imgNamedBody, [["img-named-body.png", "lazy"]]);

      const formNamedBody = await collect(
        `<form name="body"></form>
        <img src="form-named-body-visible.png" loading="lazy" style="margin-top: 80px">`,
        bodyPropStyle
      );
      assert.deepEqual(formNamedBody, [
        ["form-named-body-visible.png", "lazy"],
      ]);

      const formDocElOverflow = await collect(
        `<form name="documentElement" style="overflow: hidden; height: 0"></form>
        <img src="form-docel-visible.png" loading="lazy" style="margin-top: 80px">`,
        bodyPropStyle
      );
      assert.deepEqual(formDocElOverflow, [["form-docel-visible.png", "lazy"]]);

      const clippedClobbers = await collect(`
        <form name="documentElement" style="width: 100px; height: 60px; overflow: hidden">
          <img src="form-docel-clip.png" loading="lazy" style="margin-left: 150px">
        </form>
        <div style="overflow: hidden">
          <form name="documentElement">
            <img src="div-form-docel-clip.png" loading="lazy" style="margin-left: 150px">
          </form>
        </div>
        <div style="overflow: hidden">
          <img name="documentElement" src="img-docel-clip.png" loading="lazy" style="margin-left: 150px">
        </div>
        <div style="overflow: hidden">
          <form name="documentElement" style="transform: translateZ(0)">
            <img src="form-docel-cb-clip.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
          </form>
        </div>
        <form name="body" style="width: 100px; height: 60px; overflow: hidden">
          <img src="form-body-clip.png" loading="lazy" style="margin-left: 150px">
        </form>`);
      assert.deepEqual(clippedClobbers, []);
    }
  );

  await t.test(
    "keeps visible clip-path images under inert subtrees and open modal dialogs",
    async () => {
      const inertRows = await collect(`
        <div inert style="clip-path: circle(40px at 50px 30px)">
          <img src="div-inert.png" loading="lazy">
        </div>
        <section inert>
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="section-inert.png" loading="lazy">
          </div>
        </section>
        <img inert src="img-inert.png" loading="lazy" style="clip-path: circle(40px at 50px 30px)">
        <div inert style="display: contents">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="contents-inert.png" loading="lazy">
          </div>
        </div>`);
      assert.deepEqual(inertRows, [
        ["div-inert.png", "lazy"],
        ["section-inert.png", "lazy"],
        ["img-inert.png", "lazy"],
        ["contents-inert.png", "lazy"],
      ]);

      const modalRows = await collect(`
        <div style="clip-path: circle(40px at 50px 30px)">
          <img src="bg-behind-modal.png" loading="lazy">
        </div>
        <dialog id="m" style="padding: 0; border: 0; margin: 0; top: 100px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="inside-modal-visible.png" loading="lazy">
          </div>
          <div style="clip-path: circle(0)">
            <img src="inside-modal-clipped.png" loading="lazy">
          </div>
        </dialog>
        <script>document.getElementById("m").showModal();</script>`);
      assert.deepEqual(modalRows, [
        ["bg-behind-modal.png", "lazy"],
        ["inside-modal-visible.png", "lazy"],
      ]);

      const nonModalRows = await collect(`
        <div style="clip-path: circle(0)">
          <img src="non-modal-clipped.png" loading="lazy">
        </div>
        <dialog open style="top: 200px">Open</dialog>`);
      assert.deepEqual(nonModalRows, []);

      const multiModalRows = await collect(`
        <div style="clip-path: circle(40px at 50px 30px)">
          <img src="bg-two-modals.png" loading="lazy">
        </div>
        <dialog id="m1" style="padding: 0; border: 0; margin: 0; top: 100px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="first-modal.png" loading="lazy">
          </div>
        </dialog>
        <dialog id="m2" style="padding: 0; border: 0; margin: 0; top: 200px; width: 20px; height: 20px"></dialog>
        <script>
          document.getElementById("m1").showModal();
          document.getElementById("m2").showModal();
        </script>`);
      assert.deepEqual(multiModalRows, [
        ["bg-two-modals.png", "lazy"],
        ["first-modal.png", "lazy"],
      ]);

      const topLayerEscapeRows = await collect(`
        <div style="width: 0; height: 0; overflow: hidden; transform: translateZ(0)">
          <dialog id="tl" style="padding: 0; border: 0; margin: 0">
            <img src="modal-escapes-transform.png" loading="lazy">
          </dialog>
        </div>
        <div style="opacity: 0">
          <div id="pop" popover style="padding: 0; border: 0; margin: 0; top: 100px">
            <img src="popover-escapes-opacity.png" loading="lazy">
          </div>
        </div>
        <script>
          document.getElementById("tl").showModal();
          document.getElementById("pop").showPopover();
        </script>`);
      assert.deepEqual(topLayerEscapeRows, [
        ["modal-escapes-transform.png", "lazy"],
        ["popover-escapes-opacity.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "keeps visible images inside internal table, ruby, and SVG foreignObject containers",
    async () => {
      const tableRubyRows = await collect(`
        <table>
          <tr style="content-visibility: hidden">
            <td><img src="tr-cv.png" loading="lazy"></td>
          </tr>
        </table>
        <table>
          <tbody style="content-visibility: hidden">
            <tr><td><img src="tbody-cv.png" loading="lazy"></td></tr>
          </tbody>
        </table>
        <table style="table-layout: fixed; width: 100px">
          <tr style="contain: paint">
            <td style="width: 100px; padding: 0">
              <img src="tr-contain.png" loading="lazy" style="margin-left: 150px">
            </td>
          </tr>
        </table>
        <table style="table-layout: fixed; width: 100px">
          <tbody style="contain: paint">
            <tr>
              <td style="width: 100px; padding: 0">
                <img src="tbody-contain.png" loading="lazy" style="margin-left: 150px">
              </td>
            </tr>
          </tbody>
        </table>
        <table style="table-layout: fixed; width: 100px">
          <tr style="overflow: hidden">
            <td style="width: 100px; padding: 0">
              <img src="tr-overflow.png" loading="lazy" style="margin-left: 150px">
            </td>
          </tr>
        </table>
        <table style="table-layout: fixed; width: 100px">
          <tbody style="overflow: hidden">
            <tr>
              <td style="width: 100px; padding: 0">
                <img src="tbody-overflow.png" loading="lazy" style="margin-left: 150px">
              </td>
            </tr>
          </tbody>
        </table>
        <table style="table-layout: fixed; width: 100px">
          <tr>
            <td style="width: 100px; padding: 0; overflow: hidden">
              <img src="td-overflow-clipped.png" loading="lazy" style="margin-left: 150px">
            </td>
          </tr>
        </table>
        <div style="overflow: hidden">
          <table>
            <tr style="contain: paint">
              <td>
                <img src="tr-contain-fixed.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
              </td>
            </tr>
          </table>
        </div>
        <ruby style="width: 100px; overflow: hidden; contain: paint; content-visibility: hidden">
          <img src="ruby-visible.png" loading="lazy" style="margin-left: 150px">
          <rt>x</rt>
        </ruby>`);
      assert.deepEqual(tableRubyRows, [
        ["tr-cv.png", "lazy"],
        ["tbody-cv.png", "lazy"],
        ["tr-contain.png", "lazy"],
        ["tbody-contain.png", "lazy"],
        ["tr-overflow.png", "lazy"],
        ["tbody-overflow.png", "lazy"],
        ["tr-contain-fixed.png", "lazy"],
        ["ruby-visible.png", "lazy"],
      ]);

      await page.setContent(`<!doctype html>
        <style>
          body { margin: 0 }
          img { display: block; width: 100px; height: 60px }
        </style>
        <svg width="100" height="60">
          <foreignObject width="100" height="60" style="content-visibility: hidden">
            <img id="fo-cv" src="fo-cv.png" loading="lazy">
          </foreignObject>
        </svg>
        <table>
          <tr>
            <td style="content-visibility: hidden">
              <img id="td-cv" src="td-cv.png" loading="lazy">
            </td>
          </tr>
        </table>`);
      const engineCvCheck = await page.evaluate((source) => {
        const rows = new Function(source)().map(({ src }) => src);
        const expected = ["fo-cv", "td-cv"]
          .filter((id) =>
            document
              .getElementById(id)
              .checkVisibility({ contentVisibilityAuto: true })
          )
          .map((id) => `${id}.png`);
        return { rows, expected };
      }, metric);
      assert.deepEqual(engineCvCheck.rows, engineCvCheck.expected);
    }
  );

  await t.test(
    "traverses cross-realm ShadowRoot hosts and cross-realm elements",
    async () => {
      const xrealmRows = await collect(`
        <iframe id="realm" style="display: none"></iframe>
        <div id="outer-clip" style="overflow: hidden"></div>
        <div id="outer-opacity" style="opacity: 0"></div>
        <div id="host-clip"></div>
        <div id="scale-clip"></div>
        <div id="sr-clip-path"></div>
        <script>
          const idoc = document.getElementById("realm").contentDocument;
          function makeSlottedHost(innerHtml) {
            const host = idoc.createElement("div");
            host.attachShadow({ mode: "open" }).innerHTML = innerHtml;
            return host;
          }

          const h1 = makeSlottedHost("<slot></slot>");
          const img1 = document.createElement("img");
          img1.src = "xrealm-outer-clipped.png";
          img1.loading = "lazy";
          img1.style.marginLeft = "150px";
          h1.appendChild(img1);
          document.getElementById("outer-clip").appendChild(h1);

          const h2 = makeSlottedHost("<slot></slot>");
          const img2 = document.createElement("img");
          img2.src = "xrealm-outer-opacity.png";
          img2.loading = "lazy";
          h2.appendChild(img2);
          document.getElementById("outer-opacity").appendChild(h2);

          const h3 = makeSlottedHost("<slot></slot>");
          h3.style.cssText = "width: 100px; height: 60px; overflow: hidden";
          const img3v = idoc.createElement("img");
          img3v.src = "xrealm-host-visible.png";
          img3v.loading = "lazy";
          const img3c = idoc.createElement("img");
          img3c.src = "xrealm-host-clipped.png";
          img3c.loading = "lazy";
          img3c.style.marginLeft = "150px";
          h3.appendChild(img3v);
          h3.appendChild(img3c);
          document.getElementById("host-clip").appendChild(h3);

          const sc = idoc.createElement("div");
          sc.style.cssText =
            "width: 100px; height: 60px; overflow: hidden; transform: scale(0.5)";
          const img4 = idoc.createElement("img");
          img4.src = "xrealm-scale-clipped.png";
          img4.loading = "lazy";
          img4.style.transform = "translateX(100px)";
          sc.appendChild(img4);
          document.getElementById("scale-clip").appendChild(sc);

          const h5 = makeSlottedHost(
            '<div style="width: 100px; height: 60px; clip-path: circle(40px at 50px 30px)"><slot></slot></div>'
          );
          const img5 = idoc.createElement("img");
          img5.src = "xrealm-sr-clip-visible.png";
          img5.loading = "lazy";
          img5.style.pointerEvents = "none";
          h5.appendChild(img5);
          document.getElementById("sr-clip-path").appendChild(h5);

          const h6 = makeSlottedHost(
            '<div style="width: 100px; height: 60px; clip-path: circle(0)"><slot></slot></div>'
          );
          const img6 = idoc.createElement("img");
          img6.src = "xrealm-sr-clip-hidden.png";
          img6.loading = "lazy";
          img6.style.pointerEvents = "none";
          h6.appendChild(img6);
          document.getElementById("sr-clip-path").appendChild(h6);
        </script>`);
      assert.deepEqual(xrealmRows, [
        ["xrealm-host-visible.png", "lazy"],
        ["xrealm-sr-clip-visible.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "keeps visible clip-path images behind Shadow-DOM modal dialogs",
    async () => {
      const openBackdropPeNone = await collect(`
        <div style="clip-path: circle(40px at 50px 30px)">
          <img src="open-sr-pe-none.png" loading="lazy">
        </div>
        <div id="mh1"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh1").attachShadow({ mode: "open" });
            sr.innerHTML =
              '<style>dialog::backdrop { pointer-events: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(openBackdropPeNone, [["open-sr-pe-none.png", "lazy"]]);

      const openBackdropDisplayNone = await collect(`
        <div style="clip-path: circle(40px at 50px 30px)">
          <img src="open-sr-display-none.png" loading="lazy">
        </div>
        <div id="mh2"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh2").attachShadow({ mode: "open" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(openBackdropDisplayNone, [
        ["open-sr-display-none.png", "lazy"],
      ]);

      const nestedOpenSr = await collect(`
        <div style="clip-path: circle(40px at 50px 30px)">
          <img src="nested-open-sr.png" loading="lazy">
        </div>
        <div id="h1"></div>
        <script>
          (() => {
            const sr1 = document.getElementById("h1").attachShadow({ mode: "open" });
            sr1.innerHTML = '<div id="h2"></div>';
            const sr2 = sr1.getElementById("h2").attachShadow({ mode: "open" });
            sr2.innerHTML =
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr2.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(nestedOpenSr, [["nested-open-sr.png", "lazy"]]);

      const closedSrDefault = await collect(`
        <div style="clip-path: circle(40px at 50px 30px)">
          <img src="closed-sr-default.png" loading="lazy">
        </div>
        <div id="mh3"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh3").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(closedSrDefault, [["closed-sr-default.png", "lazy"]]);

      const closedSrDisplayNone = await collect(`
        <div style="clip-path: circle(40px at 50px 30px)">
          <img src="closed-sr-display-none.png" loading="lazy">
        </div>
        <div id="mh4"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh4").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(closedSrDisplayNone, [
        ["closed-sr-display-none.png", "lazy"],
      ]);

      const closedSrZeroBody = await collect(
        `<img src="closed-sr-zero-body.png" loading="lazy" style="position: fixed; left: 0; top: 0; clip-path: circle(40px at 50px 30px)">
        <div id="mh5" style="height: 0"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh5").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(closedSrZeroBody, [["closed-sr-zero-body.png", "lazy"]]);

      const stackedLightAndShadow = await collect(`
        <dialog id="m1" style="padding: 0; border: 0; margin: 0; top: 0; left: 0; border-radius: 12px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="stacked-light-under-closed-sr.png" loading="lazy">
          </div>
        </dialog>
        <div id="mh6"></div>
        <script>
          (() => {
            document.getElementById("m1").showModal();
            const sr = document.getElementById("mh6").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m2" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m2").showModal();
          })();
        </script>`);
      assert.deepEqual(stackedLightAndShadow, [
        ["stacked-light-under-closed-sr.png", "lazy"],
      ]);

      const slottedSiblingShadowModal = await collect(`
        <div id="hostA">
          <img src="slotted-sibling-sr-modal.png" loading="lazy" style="pointer-events: none">
        </div>
        <div id="hostB"></div>
        <script>
          (() => {
            document.getElementById("hostA").attachShadow({ mode: "open" }).innerHTML =
              '<div style="width: 100px; height: 60px; clip-path: circle(40px at 50px 30px)"><slot></slot></div>';
            const srB = document.getElementById("hostB").attachShadow({ mode: "open" });
            srB.innerHTML =
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            srB.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(slottedSiblingShadowModal, [
        ["slotted-sibling-sr-modal.png", "lazy"],
      ]);

      const clippedWithShadowOverlay = await collect(`
        <div style="clip-path: circle(0)">
          <img src="clipped-under-closed-overlay.png" loading="lazy">
        </div>
        <div id="ov" style="width: 10px; height: 10px"></div>
        <div id="nm"></div>
        <script>
          (() => {
            document.getElementById("ov").attachShadow({ mode: "closed" }).innerHTML =
              '<div style="position: fixed; inset: 0"></div>';
            document.getElementById("nm").attachShadow({ mode: "open" }).innerHTML =
              '<dialog open style="top: 200px"></dialog>';
          })();
        </script>`);
      assert.deepEqual(clippedWithShadowOverlay, []);

      const clippedInsideSingleSrModal = await collect(`
        <div id="hostM">
          <img src="clipped-in-sr-modal.png" loading="lazy" style="pointer-events: none">
        </div>
        <script>
          (() => {
            const sr = document.getElementById("hostM").attachShadow({ mode: "open" });
            sr.innerHTML =
              '<dialog id="m" style="padding: 0; border: 0; margin: 0; top: 10px; left: 10px">' +
              '<div style="width: 100px; height: 60px; clip-path: circle(0)"><slot></slot></div></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(clippedInsideSingleSrModal, []);
    }
  );

  await t.test(
    "excludes non-transformable ruby boxes from fixed containing blocks",
    async () => {
      const rows = await collect(`
        <div style="overflow: hidden">
          <ruby style="transform: translateZ(0)">
            <img src="ruby-tf.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
            <rt>x</rt>
          </ruby>
        </div>
        <div style="overflow: hidden">
          <ruby style="perspective: 100px">
            <img src="ruby-perspective.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
            <rt>x</rt>
          </ruby>
        </div>
        <div style="overflow: hidden">
          <ruby style="will-change: transform">
            <img src="ruby-wc-tf.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
            <rt>x</rt>
          </ruby>
        </div>
        <div style="overflow: hidden">
          <ruby style="translate: 0 0">
            <img src="ruby-translate.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
            <rt>x</rt>
          </ruby>
        </div>
        <div style="overflow: hidden">
          <ruby>
            x
            <rt style="transform: translateZ(0)">
              <img src="rt-tf.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
            </rt>
          </ruby>
        </div>
        <div style="overflow: hidden">
          <ruby>
            <span style="display: ruby-base; transform: translateZ(0)">
              <img src="ruby-base-tf.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
            </span>
            <rt>x</rt>
          </ruby>
        </div>
        <div style="overflow: hidden">
          <ruby style="filter: contrast(1)">
            <img src="ruby-filter-clipped.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
            <rt>x</rt>
          </ruby>
        </div>
        <div style="overflow: hidden">
          <table>
            <tr style="transform: translateZ(0)">
              <td>
                <img src="tr-tf-clipped.png" loading="lazy" style="position: fixed; left: 150px; top: 0">
              </td>
            </tr>
          </table>
        </div>`);
      assert.deepEqual(rows, [
        ["ruby-tf.png", "lazy"],
        ["ruby-perspective.png", "lazy"],
        ["ruby-wc-tf.png", "lazy"],
        ["ruby-translate.png", "lazy"],
        ["rt-tf.png", "lazy"],
        ["ruby-base-tf.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "scales clip-path: inset() on SVG groups, nested SVG, and foreignObject",
    async () => {
      const rows = await collect(`
        <svg width="200" height="60" style="display: block">
          <g style="transform: scale(0.5); transform-origin: 0 0; clip-path: inset(0 60px 0 0)">
            <foreignObject width="100" height="60">
              <img src="svg-g-scale-visible.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="60" style="display: block">
          <g style="transform: scale(0.5); transform-origin: 0 0; clip-path: inset(0 100px 0 0)">
            <foreignObject width="100" height="60">
              <img src="svg-g-scale-clipped.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="60" style="display: block">
          <foreignObject width="100" height="60" style="transform: scale(0.5); transform-origin: 0 0; clip-path: inset(0 60px 0 0)">
            <img src="svg-fo-scale-visible.png" loading="lazy" style="width: 30px; height: 60px">
          </foreignObject>
        </svg>
        <svg width="200" height="60" style="display: block">
          <foreignObject width="100" height="60" style="transform: scale(0.5); transform-origin: 0 0; clip-path: inset(0 100px 0 0)">
            <img src="svg-fo-scale-clipped.png" loading="lazy" style="width: 30px; height: 60px">
          </foreignObject>
        </svg>
        <svg width="200" height="60" style="display: block">
          <svg width="100" height="60" style="transform: scale(0.5); transform-origin: 0 0; clip-path: inset(0 60px 0 0)">
            <foreignObject width="100" height="60">
              <img src="svg-nested-scale-visible.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </svg>
        </svg>
        <svg width="200" height="120" viewBox="0 0 100 60" style="display: block">
          <g style="clip-path: inset(0 60px 0 0)">
            <foreignObject width="100" height="60">
              <img src="svg-viewbox-g-visible.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="120" viewBox="0 0 100 60" style="display: block">
          <g style="clip-path: inset(0 60px 0 0)">
            <foreignObject width="100" height="60">
              <img src="svg-viewbox-g-clipped.png" loading="lazy" style="width: 30px; height: 60px; margin-left: 50px">
            </foreignObject>
          </g>
        </svg>`);
      assert.deepEqual(rows, [
        ["svg-g-scale-visible.png", "lazy"],
        ["svg-fo-scale-visible.png", "lazy"],
        ["svg-nested-scale-visible.png", "lazy"],
        ["svg-viewbox-g-visible.png", "lazy"],
      ]);

      const xrealmSvgRows = await collect(`
        <div id="xrealm-svg-mount"></div>
        <iframe id="svg-realm" style="display: none"></iframe>
        <script>
          (() => {
            const idoc = document.getElementById("svg-realm").contentDocument;
            const svg = idoc.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.setAttribute("width", "200");
            svg.setAttribute("height", "120");
            svg.style.display = "block";
            const g = idoc.createElementNS("http://www.w3.org/2000/svg", "g");
            g.style.cssText =
              "transform: scale(0.5); transform-origin: 0 0; clip-path: inset(0 60px 0 0)";
            const fo = idoc.createElementNS(
              "http://www.w3.org/2000/svg",
              "foreignObject"
            );
            fo.setAttribute("width", "100");
            fo.setAttribute("height", "60");
            const img = idoc.createElement("img");
            img.src = "xrealm-svg-g-visible.png";
            img.loading = "lazy";
            img.style.cssText = "display: block; width: 30px; height: 60px";
            fo.appendChild(img);
            g.appendChild(fo);
            svg.appendChild(g);
            document.getElementById("xrealm-svg-mount").appendChild(svg);
          })();
        </script>`);
      assert.deepEqual(xrealmSvgRows, [["xrealm-svg-g-visible.png", "lazy"]]);
    }
  );

  await t.test(
    "uses getScreenCTM on nested SVG and handles stroked SVG group clip-path insets",
    async () => {
      const nestedSvgRows = await collect(`
        <svg width="200" height="120" style="display: block">
          <svg width="200" height="120" style="clip-path: inset(0 0 0 20px)">
            <foreignObject width="50" height="60">
              <img src="nested-svg-inset-visible.png" loading="lazy" style="width: 50px; height: 60px">
            </foreignObject>
          </svg>
        </svg>
        <svg width="200" height="120" style="display: block">
          <svg width="200" height="120" style="border: 20px solid transparent; overflow: hidden">
            <foreignObject width="50" height="60">
              <img src="nested-svg-border-visible.png" loading="lazy" style="width: 50px; height: 60px">
            </foreignObject>
          </svg>
        </svg>
        <svg width="200" height="120" style="display: block">
          <svg width="200" height="120" style="transform: scale(0.5); transform-origin: 0 0; clip-path: inset(0 0 0 20px)">
            <foreignObject width="50" height="60">
              <img src="nested-svg-scale-inset-visible.png" loading="lazy" style="width: 50px; height: 60px">
            </foreignObject>
          </svg>
        </svg>
        <svg width="200" height="120" style="display: block">
          <svg width="200" height="120" style="clip-path: inset(0 0 0 60px)">
            <foreignObject width="50" height="60">
              <img src="nested-svg-inset-clipped.png" loading="lazy" style="width: 50px; height: 60px">
            </foreignObject>
          </svg>
        </svg>`);
      assert.deepEqual(nestedSvgRows, [
        ["nested-svg-inset-visible.png", "lazy"],
        ["nested-svg-border-visible.png", "lazy"],
        ["nested-svg-scale-inset-visible.png", "lazy"],
      ]);

      const strokedGroupRows = await collect(`
        <svg width="200" height="120" style="display: block">
          <g style="clip-path: inset(0 60px 0 0)">
            <rect x="20" y="20" width="50" height="60" stroke="blue" stroke-width="40" fill="none" />
            <foreignObject x="20" y="20" width="50" height="60">
              <img src="stroked-g-visible.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="120" style="display: block">
          <g style="transform: scale(0.5); transform-origin: 0 0; clip-path: inset(0 60px 0 0)">
            <rect x="20" y="20" width="50" height="60" stroke="blue" stroke-width="40" fill="none" />
            <foreignObject x="20" y="20" width="50" height="60">
              <img src="stroked-g-scale-visible.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="120" viewBox="0 0 100 60" style="display: block">
          <g style="clip-path: inset(0 40px 0 0)">
            <rect x="20" y="20" width="50" height="60" stroke="blue" stroke-width="40" fill="none" />
            <foreignObject x="20" y="20" width="50" height="60">
              <img src="stroked-g-viewbox-visible.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="120" style="display: block">
          <g style="clip-path: inset(0 90px 0 0)">
            <rect x="20" y="20" width="50" height="60" stroke="blue" stroke-width="40" fill="none" />
            <foreignObject x="20" y="20" width="50" height="60">
              <img src="stroked-g-clipped.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="120" style="display: block">
          <g style="transform: translate(100px, 0) rotate(90deg); transform-origin: 0 0; clip-path: inset(0 60px 0 0)">
            <foreignObject width="100" height="60">
              <img src="rotated-g-inset-visible.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </g>
        </svg>`);
      assert.deepEqual(strokedGroupRows, [
        ["stroked-g-visible.png", "lazy"],
        ["stroked-g-scale-visible.png", "lazy"],
        ["stroked-g-viewbox-visible.png", "lazy"],
        ["rotated-g-inset-visible.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "probes innermost unclipped ancestors, axis-aligned 3D transforms, and tall rounded containers for inertness",
    async () => {
      const appShellZeroBody = await collect(
        `<div id="app" style="position: fixed; inset: 0; width: auto; height: auto">
          <main style="width: 200px; height: 120px">
            <div style="clip-path: circle(40px at 50px 30px)">
              <img src="app-shell-zero-body.png" loading="lazy">
            </div>
          </main>
        </div>
        <script>
          (() => {
            const sr = document.getElementById("app").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(appShellZeroBody, [["app-shell-zero-body.png", "lazy"]]);

      const appShellPeNoneBody = await collect(
        `<div id="app" style="position: fixed; inset: 0; width: auto; height: auto; pointer-events: auto">
          <main style="width: 200px; height: 120px">
            <div style="clip-path: circle(40px at 50px 30px)">
              <img src="app-shell-pe-none.png" loading="lazy">
            </div>
          </main>
        </div>
        <script>
          (() => {
            const sr = document.getElementById("app").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<slot></slot><dialog id="m" style="margin: auto; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { pointer-events: none }"
      );
      assert.deepEqual(appShellPeNoneBody, [["app-shell-pe-none.png", "lazy"]]);

      const bodyShadowModal = await collect(`
        <main style="width: 200px; height: 120px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="body-closed-sr-modal.png" loading="lazy">
          </div>
        </main>
        <script>
          (() => {
            const sr = document.body.attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(bodyShadowModal, [["body-closed-sr-modal.png", "lazy"]]);

      const closedSrInertSlot = await collect(`
        <div id="host" style="width: 200px; height: 120px">
          <main style="width: 200px; height: 120px">
            <div style="clip-path: circle(40px at 50px 30px)">
              <img src="closed-sr-inert-slot.png" loading="lazy">
            </div>
          </main>
        </div>
        <script>
          document.getElementById("host").attachShadow({ mode: "closed" }).innerHTML =
            '<div inert style="width: 200px; height: 120px"><slot></slot></div>';
        </script>`);
      assert.deepEqual(closedSrInertSlot, [
        ["closed-sr-inert-slot.png", "lazy"],
      ]);

      const matrix3dBody = await collect(
        `<div style="clip-path: circle(40px at 50px 30px)">
          <img src="matrix3d-body-visible.png" loading="lazy">
        </div>
        <div id="mh"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { transform: translateZ(1px) }"
      );
      assert.deepEqual(matrix3dBody, [["matrix3d-body-visible.png", "lazy"]]);

      const matrix3dStackedDialog = await collect(`
        <dialog id="m1" style="padding: 0; border: 0; margin: 0; top: 0; left: 0; transform: translate3d(0, 0, 1px)">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="matrix3d-dialog-visible.png" loading="lazy">
          </div>
        </dialog>
        <div id="mh"></div>
        <script>
          (() => {
            document.getElementById("m1").showModal();
            const sr = document.getElementById("mh").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m2" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m2").showModal();
          })();
        </script>`);
      assert.deepEqual(matrix3dStackedDialog, [
        ["matrix3d-dialog-visible.png", "lazy"],
      ]);

      const tallRoundedDialog = await collect(`
        <dialog id="m1" style="padding: 0; border: 0; margin: 0; top: 0; left: 0; width: 200px; height: 1500px; border-radius: 12px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="tall-rounded-dialog-visible.png" loading="lazy">
          </div>
        </dialog>
        <div id="mh"></div>
        <script>
          (() => {
            document.getElementById("m1").showModal();
            const sr = document.getElementById("mh").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m2" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m2").showModal();
          })();
        </script>`);
      assert.deepEqual(tallRoundedDialog, [
        ["tall-rounded-dialog-visible.png", "lazy"],
      ]);

      const tallRoundedBody = await collect(
        `<div style="clip-path: circle(40px at 50px 30px)">
          <img src="tall-rounded-body-visible.png" loading="lazy">
        </div>
        <div id="mh"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 2000px; border-radius: 12px }"
      );
      assert.deepEqual(tallRoundedBody, [
        ["tall-rounded-body-visible.png", "lazy"],
      ]);

      const zeroBodyFixedSpa = await collect(
        `<header style="position: fixed; top: 0; left: 0; width: 390px; height: 40px"></header>
        <img src="zero-body-spa-visible.png" loading="lazy" style="position: fixed; top: 60px; left: 0; clip-path: circle(40px at 50px 30px)">
        <div id="mh" style="height: 0"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(zeroBodyFixedSpa, [
        ["zero-body-spa-visible.png", "lazy"],
      ]);

      const clipped3dRoundedBody = await collect(
        `<div style="clip-path: circle(0)">
          <img src="clipped-3d-rounded-body.png" loading="lazy">
        </div>`,
        "body { height: 2000px; border-radius: 12px; transform: translateZ(1px) }"
      );
      assert.deepEqual(clipped3dRoundedBody, []);

      const clippedInsideClosedModal = await collect(`
        <div id="active-host" style="width: 200px; height: 120px">
          <main style="width: 200px; height: 120px">
            <div style="clip-path: circle(0)">
              <img src="clipped-inside-closed-modal.png" loading="lazy">
            </div>
          </main>
        </div>
        <script>
          (() => {
            const sr = document.getElementById("active-host").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<dialog id="m" style="padding: 0; border: 0; margin: 0; top: 0; left: 0"><slot></slot></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(clippedInsideClosedModal, []);

      const clippedTallActiveDialog = await collect(`
        <dialog id="m1" style="padding: 0; border: 0; margin: 0; top: 0; left: 0; width: 200px; height: 1500px; border-radius: 12px">
          <div style="clip-path: circle(0)">
            <img src="clipped-tall-active-dialog.png" loading="lazy">
          </div>
        </dialog>
        <script>document.getElementById("m1").showModal();</script>`);
      assert.deepEqual(clippedTallActiveDialog, []);
    }
  );

  await t.test(
    "detects inertness behind direct closed-SR modal hosts and non-rendered SPA siblings",
    async () => {
      const directAppHost = await collect(`
        <div id="app" style="width: 200px; height: 120px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="direct-app-modal.png" loading="lazy">
          </div>
        </div>
        <script>
          (() => {
            const sr = document.getElementById("app").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(directAppHost, [["direct-app-modal.png", "lazy"]]);

      const directImgHost = await collect(`
        <div id="app" style="width: 200px; height: 120px">
          <img src="direct-img-modal.png" loading="lazy" style="clip-path: circle(40px at 50px 30px)">
        </div>
        <script>
          (() => {
            const sr = document.getElementById("app").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(directImgHost, [["direct-img-modal.png", "lazy"]]);

      const cardInsideMain = await collect(`
        <main style="width: 200px; height: 120px">
          <div id="card" style="width: 200px; height: 120px">
            <div style="clip-path: circle(40px at 50px 30px)">
              <img src="card-in-main-modal.png" loading="lazy">
            </div>
          </div>
        </main>
        <script>
          (() => {
            const sr = document.getElementById("card").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(cardInsideMain, [["card-in-main-modal.png", "lazy"]]);

      const transparentCoveringModal = await collect(`
        <div id="app" style="width: 200px; height: 120px">
          <section style="display: contents">
            <div style="clip-path: circle(40px at 50px 30px)">
              <img src="transparent-cover-modal.png" loading="lazy">
            </div>
          </section>
        </div>
        <script>
          (() => {
            const sr = document.getElementById("app").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<slot></slot><dialog id="m" style="top: 0; left: 0; margin: 0; padding: 0; border: 0; width: 200px; height: 120px; background: transparent"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(transparentCoveringModal, [
        ["transparent-cover-modal.png", "lazy"],
      ]);

      const directBodyClosedModal = await collect(`
        <div style="clip-path: circle(40px at 50px 30px)">
          <img src="direct-body-modal.png" loading="lazy">
        </div>
        <script>
          (() => {
            const sr = document.body.attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(directBodyClosedModal, [
        ["direct-body-modal.png", "lazy"],
      ]);

      const zeroBodyHeaderAndAppModal = await collect(
        `<header style="position: fixed; top: 0; left: 0; width: 390px; height: 40px"></header>
        <div id="app" style="position: fixed; inset: 0; width: auto; height: auto">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="zero-body-app-modal.png" loading="lazy">
          </div>
        </div>
        <script>
          (() => {
            const sr = document.getElementById("app").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<slot></slot><dialog id="m" style="top: 0; left: 0; margin: 0; padding: 0; border: 0; width: 390px; height: 640px; background: transparent"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(zeroBodyHeaderAndAppModal, [
        ["zero-body-app-modal.png", "lazy"],
      ]);

      const openSrWrappingClosedModal = await collect(`
        <div id="outer" style="width: 200px; height: 120px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="open-wraps-closed-modal.png" loading="lazy">
          </div>
        </div>
        <script>
          (() => {
            const osr = document.getElementById("outer").attachShadow({ mode: "open" });
            osr.innerHTML = '<div id="app" style="width: 200px; height: 120px"><slot></slot></div>';
            const csr = osr.getElementById("app").attachShadow({ mode: "closed" });
            csr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            csr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(openSrWrappingClosedModal, [
        ["open-wraps-closed-modal.png", "lazy"],
      ]);

      const closedModalSlottedInOpenSr = await collect(`
        <div id="outer" style="width: 200px; height: 120px">
          <div id="card" style="width: 200px; height: 120px">
            <div style="clip-path: circle(40px at 50px 30px)">
              <img src="closed-in-open-sr-modal.png" loading="lazy">
            </div>
          </div>
        </div>
        <script>
          (() => {
            document.getElementById("outer").attachShadow({ mode: "open" }).innerHTML =
              '<div id="wrap" style="width: 200px; height: 120px"><slot></slot></div>';
            const csr = document.getElementById("card").attachShadow({ mode: "closed" });
            csr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            csr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(closedModalSlottedInOpenSr, [
        ["closed-in-open-sr-modal.png", "lazy"],
      ]);

      const nonRenderedSiblingsSpa = await collect(
        `${"<script></script>".repeat(
          16
        )}${'<div style="display: none"></div>'.repeat(
          17
        )}${'<div style="height: 0"></div>'.repeat(10)}
        <header style="position: fixed; top: 0; left: 0; width: 390px; height: 40px"></header>
        <img src="spa-past-scripts-visible.png" loading="lazy" style="position: fixed; top: 60px; left: 0; clip-path: circle(40px at 50px 30px)">
        <div id="mh" style="height: 0"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(nonRenderedSiblingsSpa, [
        ["spa-past-scripts-visible.png", "lazy"],
      ]);

      const inverseControls = await collect(
        `<div id="panel" style="position: fixed; top: 200px; left: 0; width: 200px; height: 120px">
          <div style="clip-path: circle(0)">
            <img src="fixed-outside-body-clipped.png" loading="lazy">
          </div>
        </div>
        <div id="ovhost" style="width: 200px; height: 120px">
          <div style="clip-path: circle(0)">
            <img src="closed-overlay-host-clipped.png" loading="lazy">
          </div>
        </div>
        <script>
          document.getElementById("ovhost").attachShadow({ mode: "closed" }).innerHTML =
            '<slot></slot><div style="position: fixed; inset: 0"></div>';
        </script>`,
        "body { height: 60px }"
      );
      assert.deepEqual(inverseControls, []);

      const activeClosedModalInOpenSr = await collect(`
        <div id="outer" style="width: 200px; height: 120px">
          <main style="width: 200px; height: 120px">
            <div style="clip-path: circle(0)">
              <img src="active-modal-in-open-sr-clipped.png" loading="lazy">
            </div>
          </main>
        </div>
        <script>
          (() => {
            const osr = document.getElementById("outer").attachShadow({ mode: "open" });
            osr.innerHTML = '<div id="active-host" style="width: 200px; height: 120px"><slot></slot></div>';
            const csr = osr.getElementById("active-host").attachShadow({ mode: "closed" });
            csr.innerHTML =
              '<dialog id="m" style="top: 0; left: 0; margin: 0; padding: 0; border: 0"><slot></slot></dialog>';
            csr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(activeClosedModalInOpenSr, []);
    }
  );

  await t.test(
    "preserves 1px SVG group inset slivers under outer shapes and ignores CSS borders on nested SVG",
    async () => {
      const sliverRows = await collect(`
        <svg width="200" height="120" style="display: block">
          <g style="clip-path: circle(100px at 50px 30px)">
            <g style="clip-path: inset(0 60px 0 39px)">
              <foreignObject width="100" height="60">
                <img src="svg-sliver-under-g-circle.png" loading="lazy">
              </foreignObject>
            </g>
          </g>
        </svg>
        <div style="width: 200px; height: 120px; clip-path: circle(100px at 50px 30px)">
          <svg width="200" height="120" style="display: block">
            <g style="clip-path: inset(0 60px 0 39px)">
              <foreignObject width="100" height="60">
                <img src="svg-sliver-under-div-circle.png" loading="lazy">
              </foreignObject>
            </g>
          </svg>
        </div>
        <svg width="200" height="120" style="display: block">
          <g style="clip-path: circle(100px at 50px 30px)">
            <g style="clip-path: inset(0 50px 0 49px)">
              <foreignObject width="100" height="60">
                <img src="svg-sliver-x49-50.png" loading="lazy">
              </foreignObject>
            </g>
          </g>
        </svg>
        <svg width="200" height="120" style="display: block">
          <g style="clip-path: circle(0)">
            <g style="clip-path: inset(0 60px 0 39px)">
              <foreignObject width="100" height="60">
                <img src="svg-sliver-under-circle0.png" loading="lazy">
              </foreignObject>
            </g>
          </g>
        </svg>`);
      assert.deepEqual(sliverRows, [
        ["svg-sliver-under-g-circle.png", "lazy"],
        ["svg-sliver-under-div-circle.png", "lazy"],
        ["svg-sliver-x49-50.png", "lazy"],
      ]);

      const strokedUnderCircleRows = await collect(`
        <svg width="200" height="120" style="display: block">
          <g style="clip-path: circle(100px at 50px 50px)">
            <g style="clip-path: inset(0 60px 0 0)">
              <rect x="20" y="20" width="50" height="60" stroke="blue" stroke-width="40" fill="none" />
              <foreignObject x="20" y="20" width="50" height="60">
                <img src="stroked-g-under-circle.png" loading="lazy" style="width: 30px; height: 60px">
              </foreignObject>
            </g>
          </g>
        </svg>
        <svg width="200" height="120" style="display: block">
          <g style="clip-path: circle(100px at 50px 50px)">
            <g style="clip-path: inset(0 90px 0 0)">
              <rect x="20" y="20" width="50" height="60" stroke="blue" stroke-width="40" fill="none" />
              <foreignObject x="20" y="20" width="50" height="60">
                <img src="stroked-g-under-circle-clipped.png" loading="lazy" style="width: 30px; height: 60px">
              </foreignObject>
            </g>
          </g>
        </svg>`);
      assert.deepEqual(strokedUnderCircleRows, [
        ["stroked-g-under-circle.png", "lazy"],
      ]);

      const nestedSvgBorderRows = await collect(`
        <svg width="200" height="120" style="display: block">
          <svg width="200" height="120" viewBox="0 0 100 60" style="border: 35px solid transparent; overflow: hidden">
            <foreignObject width="100" height="60">
              <img src="nested-svg-vb2x-border35.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </svg>
        </svg>
        <svg width="200" height="120" style="display: block">
          <svg width="200" height="120" viewBox="0 0 50 30" style="border: 15px solid transparent; overflow: hidden">
            <foreignObject width="50" height="30">
              <img src="nested-svg-vb4x-border15.png" loading="lazy" style="width: 15px; height: 30px">
            </foreignObject>
          </svg>
        </svg>
        <svg width="200" height="120" style="display: block">
          <svg width="200" height="120" style="border: 50px solid transparent; overflow: hidden">
            <foreignObject width="40" height="60">
              <img src="nested-svg-border50.png" loading="lazy" style="width: 40px; height: 60px">
            </foreignObject>
          </svg>
        </svg>
        <svg width="100" height="60" style="display: block; box-sizing: border-box; border: 50px solid transparent; overflow: hidden">
          <foreignObject width="100" height="60">
            <img src="outer-svg-border-clipped.png" loading="lazy" style="width: 30px; height: 60px">
          </foreignObject>
        </svg>`);
      assert.deepEqual(nestedSvgBorderRows, [
        ["nested-svg-vb2x-border35.png", "lazy"],
        ["nested-svg-vb4x-border15.png", "lazy"],
        ["nested-svg-border50.png", "lazy"],
      ]);
    }
  );

  await t.test(
    "handles negative scales, 180-degree rotations, CSS scale, and rotated or flipped ancestors",
    async () => {
      const flippedDirect = await collect(`
        <div style="transform: scaleX(-1); clip-path: inset(0 60px 0 0)">
          <img src="scale-x-neg-inset.png" loading="lazy" style="width: 30px; height: 60px">
        </div>
        <div style="transform: rotate(180deg); clip-path: inset(0 60px 0 0)">
          <img src="rot180-inset.png" loading="lazy" style="width: 30px; height: 60px">
        </div>
        <div style="transform: scaleY(-1); clip-path: inset(0 0 40px 0)">
          <img src="scale-y-neg-inset.png" loading="lazy" style="width: 100px; height: 20px">
        </div>
        <div style="scale: -1 1; clip-path: inset(0 60px 0 0)">
          <img src="css-scale-neg-inset.png" loading="lazy" style="width: 30px; height: 60px">
        </div>
        <div style="border-right: 60px solid transparent; overflow: hidden; transform: scaleX(-1)">
          <img src="scale-x-neg-overflow-border.png" loading="lazy" style="width: 30px; height: 60px">
        </div>
        <div style="position: absolute; top: 320px; left: 0; transform: scaleX(-1); clip: rect(0, 40px, 60px, 0)">
          <img src="scale-x-neg-legacy-clip.png" loading="lazy" style="width: 30px; height: 60px">
        </div>`);
      assert.deepEqual(flippedDirect, [
        ["scale-x-neg-inset.png", "lazy"],
        ["rot180-inset.png", "lazy"],
        ["scale-y-neg-inset.png", "lazy"],
        ["css-scale-neg-inset.png", "lazy"],
        ["scale-x-neg-overflow-border.png", "lazy"],
        ["scale-x-neg-legacy-clip.png", "lazy"],
      ]);

      const flippedSvgAndAncestors = await collect(`
        <svg width="200" height="60" style="display: block">
          <foreignObject width="100" height="60" style="transform: scaleX(-1); transform-origin: 50px 30px; clip-path: inset(0 60px 0 0)">
            <img src="fo-scale-x-neg-inset.png" loading="lazy" style="width: 30px; height: 60px">
          </foreignObject>
        </svg>
        <svg width="200" height="60" style="display: block">
          <svg width="100" height="60" style="transform: scaleX(-1); transform-origin: 50px 30px; clip-path: inset(0 60px 0 0)">
            <foreignObject width="100" height="60">
              <img src="nested-svg-scale-x-neg-inset.png" loading="lazy" style="width: 30px; height: 60px">
            </foreignObject>
          </svg>
        </svg>
        <div style="transform: scaleX(-1)">
          <div style="clip-path: inset(0 60px 0 0)">
            <img src="anc-scale-x-neg-child-inset.png" loading="lazy" style="width: 30px; height: 60px">
          </div>
        </div>
        <svg width="200" height="60" style="display: block">
          <g transform="translate(100, 0) scale(-1, 1)">
            <foreignObject width="100" height="60">
              <div style="clip-path: inset(0 60px 0 0)">
                <img src="svg-attr-flip-html-inset.png" loading="lazy" style="width: 30px; height: 60px">
              </div>
            </foreignObject>
          </g>
        </svg>`);
      assert.deepEqual(flippedSvgAndAncestors, [
        ["fo-scale-x-neg-inset.png", "lazy"],
        ["nested-svg-scale-x-neg-inset.png", "lazy"],
        ["anc-scale-x-neg-child-inset.png", "lazy"],
        ["svg-attr-flip-html-inset.png", "lazy"],
      ]);

      const rotated90Visible = await collect(`
        <div style="position: absolute; top: 0; left: 0; transform: translate(100px, 0) rotate(90deg); transform-origin: 0 0">
          <div style="clip-path: inset(0 60px 0 0)">
            <img src="anc-rot90-child-inset.png" loading="lazy" style="width: 30px; height: 20px">
          </div>
        </div>
        <div style="position: absolute; top: 120px; left: 0; width: 160px; transform: translate(100px, 0) rotate(90deg); transform-origin: 0 0">
          <div style="border-right: 60px solid transparent; overflow: hidden">
            <img src="anc-rot90-child-overflow-border.png" loading="lazy" style="width: 30px; height: 20px">
          </div>
        </div>
        <div style="position: absolute; top: 280px; left: 0; border-right: 60px solid transparent; overflow: hidden; transform: translate(100px, 0) rotate(90deg); transform-origin: 0 0">
          <img src="self-rot90-overflow-border.png" loading="lazy" style="width: 30px; height: 20px">
        </div>
        <div style="position: absolute; top: 440px; left: 0; transform: translate(100px, 0) rotate(90deg); transform-origin: 0 0; clip: rect(0, 40px, 60px, 0)">
          <img src="self-rot90-legacy-clip.png" loading="lazy" style="width: 30px; height: 20px">
        </div>`);
      assert.deepEqual(rotated90Visible, [
        ["anc-rot90-child-inset.png", "lazy"],
        ["anc-rot90-child-overflow-border.png", "lazy"],
        ["self-rot90-overflow-border.png", "lazy"],
        ["self-rot90-legacy-clip.png", "lazy"],
      ]);

      const clippedCompactInverses = await collect(`
        <div style="transform: scaleX(-1); clip-path: inset(0 80px 0 0)">
          <img src="scale-x-neg-inset-clipped.png" loading="lazy" style="width: 30px; height: 60px; margin-left: 50px">
        </div>
        <div style="position: absolute; top: 70px; left: 0; transform: scaleX(-1); clip: rect(0, 20px, 60px, 0)">
          <img src="scale-x-neg-legacy-clipped.png" loading="lazy" style="width: 30px; height: 60px; margin-left: 50px">
        </div>
        <div style="position: absolute; top: 140px; left: 0; overflow: hidden; transform: translate(100px, 0) rotate(90deg); transform-origin: 0 0">
          <img src="rot90-overflow-clipped.png" loading="lazy" style="width: 30px; height: 60px; margin-left: 150px">
        </div>
        <div style="position: absolute; top: 260px; left: 0; width: 200px; height: 120px; scale: 1 1 -1; backface-visibility: hidden">
          <div style="clip-path: circle(0)">
            <img src="css-scale-z-neg-backface-circle0.png" loading="lazy">
          </div>
        </div>
        <svg width="200" height="60" style="position: absolute; top: 400px; left: 0; display: block">
          <g transform="translate(100, 0) scale(-1, 1)">
            <foreignObject width="100" height="60">
              <div style="clip-path: circle(0)">
                <img src="svg-attr-flip-circle0.png" loading="lazy" style="width: 30px; height: 60px">
              </div>
            </foreignObject>
          </g>
        </svg>`);
      assert.deepEqual(clippedCompactInverses, []);

      const flippedRoundedCircle0 = await collect(`
        <div style="width: 200px; height: 1500px; transform: scaleX(-1); border-top-left-radius: 190px 1000px">
          <div style="clip-path: circle(0)">
            <img src="flipped-rounded-circle0.png" loading="lazy">
          </div>
        </div>`);
      assert.deepEqual(flippedRoundedCircle0, []);

      const flippedRoundedOverflowCircle0 = await collect(`
        <div style="width: 200px; height: 1500px; transform: scaleX(-1); overflow: hidden; border-top-left-radius: 190px 1000px">
          <main style="width: 200px; height: 1500px">
            <div style="clip-path: circle(0)">
              <img src="flipped-rounded-overflow-circle0.png" loading="lazy">
            </div>
          </main>
        </div>`);
      assert.deepEqual(flippedRoundedOverflowCircle0, []);

      const cssScaleNegRoundedCircle0 = await collect(`
        <div style="width: 200px; height: 1500px; scale: -1 1; border-top-left-radius: 190px 1000px">
          <div style="clip-path: circle(0)">
            <img src="css-scale-neg-rounded-circle0.png" loading="lazy">
          </div>
        </div>`);
      assert.deepEqual(cssScaleNegRoundedCircle0, []);
    }
  );

  await t.test(
    "handles closed-SR modals inside pointer-events-none dialogs or popovers, offscreen SPA siblings, and foreignObject pointer-events-none",
    async () => {
      const dialogPeNoneClosedModal = await collect(`
        <dialog id="m1" style="top: 0; left: 0; margin: 0; padding: 0; border: 0; background: transparent; pointer-events: none">
          <div id="card" style="width: 200px; height: 120px; pointer-events: auto">
            <div style="clip-path: circle(40px at 50px 30px)">
              <img src="dialog-pe-none-closed-modal.png" loading="lazy">
            </div>
          </div>
        </dialog>
        <script>
          (() => {
            document.getElementById("m1").showModal();
            const sr = document.getElementById("card").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m2" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m2").showModal();
          })();
        </script>`);
      assert.deepEqual(dialogPeNoneClosedModal, [
        ["dialog-pe-none-closed-modal.png", "lazy"],
      ]);

      const dialogH0ClosedModal = await collect(`
        <dialog id="m1" style="top: 0; left: 0; margin: 0; padding: 0; border: 0; height: 0; overflow: visible">
          <div id="card" style="width: 200px; height: 120px">
            <div style="clip-path: circle(40px at 50px 30px)">
              <img src="dialog-h0-closed-modal.png" loading="lazy">
            </div>
          </div>
        </dialog>
        <script>
          (() => {
            document.getElementById("m1").showModal();
            const sr = document.getElementById("card").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m2" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m2").showModal();
          })();
        </script>`);
      assert.deepEqual(dialogH0ClosedModal, [
        ["dialog-h0-closed-modal.png", "lazy"],
      ]);

      const popoverClosedModal = await collect(`
        <div id="pop" popover style="inset: auto; top: 0; left: 0; margin: 0; padding: 0; border: 0; width: 200px; height: 120px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="popover-closed-modal.png" loading="lazy">
          </div>
        </div>
        <script>
          (() => {
            const pop = document.getElementById("pop");
            pop.showPopover();
            const sr = pop.attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(popoverClosedModal, [
        ["popover-closed-modal.png", "lazy"],
      ]);

      const popoverClosedModalNoBackdrop = await collect(`
        <header style="position: fixed; top: 0; left: 0; width: 390px; height: 40px"></header>
        <div id="pop" popover style="inset: auto; top: 0; left: 0; margin: 0; padding: 0; border: 0; width: 200px; height: 120px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="popover-closed-modal-no-bd.png" loading="lazy">
          </div>
        </div>
        <script>
          (() => {
            const pop = document.getElementById("pop");
            pop.showPopover();
            const sr = pop.attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<slot></slot><dialog id="m" style="top: 0; left: 0; margin: 0; padding: 0; border: 0; width: 200px; height: 120px; background: transparent"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`);
      assert.deepEqual(popoverClosedModalNoBackdrop, [
        ["popover-closed-modal-no-bd.png", "lazy"],
      ]);

      const zeroBodySingleAppClosedModal = await collect(
        `<div id="app" style="width: 200px; height: 120px">
          <div style="clip-path: circle(40px at 50px 30px)">
            <img src="zero-body-single-app-modal.png" loading="lazy">
          </div>
        </div>
        <script>
          (() => {
            const sr = document.getElementById("app").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<slot></slot><dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(zeroBodySingleAppClosedModal, [
        ["zero-body-single-app-modal.png", "lazy"],
      ]);

      const activeDialogPeNoneInverse = await collect(`
        <dialog id="m1" style="top: 0; left: 0; margin: 0; padding: 0; border: 0; background: transparent; pointer-events: none">
          <div id="card" style="width: 200px; height: 120px; pointer-events: auto">
            <div style="clip-path: circle(0)">
              <img src="active-dialog-pe-none-clipped.png" loading="lazy">
            </div>
          </div>
        </dialog>
        <script>document.getElementById("m1").showModal();</script>`);
      assert.deepEqual(activeDialogPeNoneInverse, []);

      const activeDialogH0Inverse = await collect(`
        <dialog id="m1" style="top: 0; left: 0; margin: 0; padding: 0; border: 0; height: 0; overflow: visible">
          <div id="card" style="width: 200px; height: 120px">
            <div style="clip-path: circle(0)">
              <img src="active-dialog-h0-clipped.png" loading="lazy">
            </div>
          </div>
        </dialog>
        <script>document.getElementById("m1").showModal();</script>`);
      assert.deepEqual(activeDialogH0Inverse, []);

      const activeDirectDialogInverse = await collect(`
        <dialog id="m1" style="top: 0; left: 0; margin: 0; padding: 0; border: 0; width: 200px; height: 120px">
          <div style="clip-path: circle(0)">
            <img src="active-direct-dialog-clipped.png" loading="lazy">
          </div>
        </dialog>
        <script>document.getElementById("m1").showModal();</script>`);
      assert.deepEqual(activeDirectDialogInverse, []);

      const activePopoverInverse = await collect(
        `<div id="pop" popover style="inset: auto; top: 0; left: 0; margin: 0; padding: 0; border: 0; width: 200px; height: 120px">
          <div style="clip-path: circle(0)">
            <img src="active-popover-clipped.png" loading="lazy">
          </div>
        </div>
        <script>document.getElementById("pop").showPopover();</script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(activePopoverInverse, []);

      const zeroBodyActiveHeaderOvhost = await collect(
        `<header style="position: fixed; top: 0; left: 0; width: 390px; height: 40px"></header>
        <div id="ovhost" style="width: 200px; height: 120px">
          <div style="clip-path: circle(0)">
            <img src="zero-body-ovhost-with-header.png" loading="lazy">
          </div>
        </div>
        <script>
          document.getElementById("ovhost").attachShadow({ mode: "closed" }).innerHTML =
            '<slot></slot><div style="position: fixed; inset: 0"></div>';
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(zeroBodyActiveHeaderOvhost, []);

      const offscreenAndRoundedSiblingsSpa = await collect(
        `${'<div style="position: absolute; left: -9999px; width: 100px; height: 60px"></div>'.repeat(
          16
        )}${'<div style="position: absolute; top: 900px; width: 100px; height: 60px"></div>'.repeat(
          16
        )}${'<div style="position: fixed; top: -60px; width: 100px; height: 100px; border-radius: 50%"></div>'.repeat(
          16
        )}
        <header style="position: fixed; top: 0; left: 0; width: 390px; height: 40px"></header>
        <img src="spa-past-offscreen-visible.png" loading="lazy" style="position: fixed; top: 60px; left: 0; clip-path: circle(40px at 50px 30px)">
        <div id="mh" style="height: 0"></div>
        <script>
          (() => {
            const sr = document.getElementById("mh").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(offscreenAndRoundedSiblingsSpa, [
        ["spa-past-offscreen-visible.png", "lazy"],
      ]);

      const scrolledSiblingsSpa = await collect(
        `${'<section style="height: 80px"></section>'.repeat(16)}
        <header style="position: fixed; top: 0; left: 0; width: 390px; height: 40px"></header>
        <div style="position: absolute; top: 2200px; width: 10px; height: 10px"></div>
        <img src="spa-past-scrolled-visible.png" loading="lazy" style="position: fixed; top: 60px; left: 0; clip-path: circle(40px at 50px 30px)">
        <div id="mh" style="height: 0"></div>
        <script>
          (() => {
            window.scrollTo(0, 1400);
            const sr = document.getElementById("mh").attachShadow({ mode: "closed" });
            sr.innerHTML =
              '<style>dialog::backdrop { display: none }</style>' +
              '<dialog id="m" style="top: 200px; margin: 0; padding: 0; border: 0; width: 20px; height: 20px"></dialog>';
            sr.getElementById("m").showModal();
          })();
        </script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(scrolledSiblingsSpa, [
        ["spa-past-scrolled-visible.png", "lazy"],
      ]);

      const scrolledSiblingsInverse = await collect(
        `${'<section style="height: 80px"></section>'.repeat(16)}
        <header style="position: fixed; top: 0; left: 0; width: 390px; height: 40px"></header>
        <div style="position: absolute; top: 2200px; width: 10px; height: 10px"></div>
        <img src="spa-past-scrolled-clipped.png" loading="lazy" style="position: fixed; top: 60px; left: 0; clip-path: circle(0)">
        <script>window.scrollTo(0, 1400);</script>`,
        "body { height: 0 }"
      );
      assert.deepEqual(scrolledSiblingsInverse, []);

      const foPointerEventsNone = await collect(`
        <svg width="200" height="60" style="display: block">
          <g transform="translate(50, 0)">
            <foreignObject width="150" height="60">
              <div style="width: 150px; height: 60px; clip-path: circle(20px at 20px 30px)">
                <img src="fo-pe-none-translate-circle-clipped.png" loading="lazy" style="width: 40px; height: 60px; margin-left: 50px; pointer-events: none">
              </div>
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="60" style="display: block">
          <g transform="translate(50, 0)">
            <foreignObject width="100" height="60" style="overflow: hidden">
              <div style="width: 100px; height: 60px; clip-path: polygon(0 0, 30px 0, 30px 60px, 0 60px)">
                <img src="fo-pe-none-translate-poly-clipped.png" loading="lazy" style="width: 40px; height: 60px; margin-left: 40px; pointer-events: none">
              </div>
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="60" style="display: block">
          <g transform="translate(80, 0)">
            <foreignObject width="120" height="60">
              <div style="width: 120px; height: 60px; clip-path: circle(20px at 20px 30px)">
                <img src="fo-pe-none-translate80-clipped.png" loading="lazy" style="width: 30px; height: 60px; margin-left: 80px; pointer-events: none">
              </div>
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="60" style="display: block">
          <g transform="translate(50, 0)">
            <foreignObject width="150" height="60">
              <div style="width: 150px; height: 60px; clip-path: circle(20px at 20px 30px)">
                <img src="fo-translate-visible.png" loading="lazy" style="width: 40px; height: 60px">
              </div>
            </foreignObject>
          </g>
        </svg>
        <svg width="200" height="60" style="display: block">
          <foreignObject width="150" height="60">
            <div style="width: 150px; height: 60px; clip-path: circle(20px at 20px 30px)">
              <img src="fo-pe-none-visible.png" loading="lazy" style="width: 40px; height: 60px; pointer-events: none">
            </div>
          </foreignObject>
        </svg>`);
      assert.deepEqual(foPointerEventsNone, [
        ["fo-translate-visible.png", "lazy"],
        ["fo-pe-none-visible.png", "lazy"],
      ]);
    }
  );
});
