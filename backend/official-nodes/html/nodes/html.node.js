/**
 * HTML Node - Parse and extract data from HTML content
 * Uses cheerio for CSS selector-based extraction
 */

const HtmlNode = {
  displayName: "HTML",
  name: "html",
  group: ["transform"],
  version: 1,
  description: "Parse and extract data from HTML content using CSS selectors",
  ai: {
    description: "Parse HTML content and extract data using CSS selectors. Supports extracting text, attributes, and HTML from elements.",
    useCases: [
      "Extract text from HTML elements",
      "Get attribute values (href, src, etc.)",
      "Parse HTML responses from HTTP requests",
      "Extract multiple elements matching a selector",
      "Get inner or outer HTML of elements"
    ],
    tags: ["html", "parse", "extract", "css", "selector", "scrape", "dom"],
    rules: [
      "Provide HTML content in the Input Field",
      "Use CSS selectors to target elements",
      "Choose extraction type: text, attribute, html, or outerHtml",
      "Enable 'Extract All' to get all matching elements as array"
    ],
    complexityScore: 2,
    jsonExample: [
      `{"operation":"extractText","inputField":"{{json.html}}","selector":"h1"}`,
      `{"operation":"extractAttribute","inputField":"{{json.html}}","selector":"a","attributeName":"href","extractAll":true}`
    ]
  },
  icon: "file:icon.svg",
  color: "#E34F26",
  defaults: {
    name: "HTML",
  },
  inputs: ["main"],
  outputs: ["main"],
  properties: [
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      default: "extractText",
      required: true,
      options: [
        { name: "Extract Text", value: "extractText", description: "Extract text content from elements" },
        { name: "Extract Attribute", value: "extractAttribute", description: "Extract attribute value (href, src, etc.)" },
        { name: "Extract HTML", value: "extractHtml", description: "Extract inner HTML of elements" },
        { name: "Extract Outer HTML", value: "extractOuterHtml", description: "Extract outer HTML including the element" },
        { name: "Extract Table", value: "extractTable", description: "Extract table data as array of objects" },
        { name: "Extract Links", value: "extractLinks", description: "Extract all links (href and text)" },
        { name: "Extract Images", value: "extractImages", description: "Extract all image sources" },
        { name: "Extract Meta", value: "extractMeta", description: "Extract meta tags (title, description, etc.)" },
        { name: "Count Elements", value: "countElements", description: "Count elements matching selector" },
        { name: "Check Exists", value: "checkExists", description: "Check if element exists" },
      ],
      description: "Operation to perform on HTML",
    },
    {
      displayName: "Input Field",
      name: "inputField",
      type: "string",
      default: "",
      required: true,
      placeholder: "{{json.html}}",
      description: "Field containing the HTML content to parse",
    },
    {
      displayName: "CSS Selector",
      name: "selector",
      type: "string",
      default: "",
      required: true,
      placeholder: "div.content, #main, a[href]",
      description: "CSS selector to target elements",
      displayOptions: {
        show: {
          operation: ["extractText", "extractAttribute", "extractHtml", "extractOuterHtml", "extractTable", "countElements", "checkExists"],
        },
      },
    },
    {
      displayName: "Attribute Name",
      name: "attributeName",
      type: "string",
      default: "href",
      required: true,
      placeholder: "href, src, class, data-id",
      description: "Name of the attribute to extract",
      displayOptions: {
        show: {
          operation: ["extractAttribute"],
        },
      },
    },
    {
      displayName: "Extract All Matches",
      name: "extractAll",
      type: "boolean",
      default: false,
      description: "Extract all matching elements as an array (otherwise returns first match)",
      displayOptions: {
        show: {
          operation: ["extractText", "extractAttribute", "extractHtml", "extractOuterHtml"],
        },
      },
    },
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      placeholder: "Add Option",
      default: {},
      description: "Additional options",
      options: [
        {
          displayName: "Output Field",
          name: "outputField",
          type: "string",
          default: "result",
          placeholder: "result",
          description: "Field name for the output (defaults to 'result')",
        },
        {
          displayName: "Trim Whitespace",
          name: "trimWhitespace",
          type: "boolean",
          default: true,
          description: "Trim whitespace from extracted text",
        },
        {
          displayName: "Include Empty",
          name: "includeEmpty",
          type: "boolean",
          default: false,
          description: "Include empty values in results when extracting all",
        },
      ],
    },
  ],


  execute: async function (inputData) {
    // Dynamic import of cheerio
    const cheerio = await import('cheerio');
    const { load } = cheerio;

    let items = [];
    if (inputData?.main?.[0]) {
      items = Array.isArray(inputData.main[0]) ? inputData.main[0] : [inputData.main[0]];
    }

    // If no items, create empty item
    if (items.length === 0) {
      items = [{ json: {} }];
    }

    const operation = await this.getNodeParameter("operation");
    const inputField = await this.getNodeParameter("inputField");
    const options = (await this.getNodeParameter("options")) || {};
    const outputField = options.outputField || "result";
    const trimWhitespace = options.trimWhitespace !== false;
    const includeEmpty = options.includeEmpty === true;

    this.logger.info("HTML node executing", {
      operation,
      itemsCount: items.length,
    });

    // Helper to resolve expressions
    const resolveExpression = (expr, json) => {
      if (typeof expr === "string" && expr.includes("{{")) {
        return expr.replace(/\{\{json\.(\w+)\}\}/g, (_, field) => json[field] ?? "");
      }
      return expr;
    };

    const results = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const data = item.json;

      try {
        const htmlContent = resolveExpression(inputField, data);

        if (!htmlContent) {
          this.logger.warn("HTML node: Empty HTML content");
          results.push({ json: { ...data, [outputField]: null, error: "Empty HTML content" } });
          continue;
        }

        const $ = load(htmlContent);
        let result;

        switch (operation) {
          case "extractText":
            result = await this.extractText($, i, trimWhitespace, includeEmpty);
            break;

          case "extractAttribute":
            result = await this.extractAttribute($, i, includeEmpty);
            break;

          case "extractHtml":
            result = await this.extractHtml($, i, false, includeEmpty);
            break;

          case "extractOuterHtml":
            result = await this.extractHtml($, i, true, includeEmpty);
            break;

          case "extractTable":
            result = await this.extractTable($, i);
            break;

          case "extractLinks":
            result = this.extractLinks($);
            break;

          case "extractImages":
            result = this.extractImages($);
            break;

          case "extractMeta":
            result = this.extractMeta($);
            break;

          case "countElements":
            result = await this.countElements($, i);
            break;

          case "checkExists":
            result = await this.checkExists($, i);
            break;

          default:
            throw new Error(`Unknown operation: ${operation}`);
        }

        results.push({ json: { ...data, [outputField]: result } });
      } catch (error) {
        this.logger.error(`HTML node error: ${error.message}`);
        results.push({ json: { ...data, [outputField]: null, error: error.message } });
      }
    }

    this.logger.info("HTML node completed", { resultsCount: results.length });

    return [{ main: results }];
  },

  async extractText($, itemIndex, trimWhitespace, includeEmpty) {
    const selector = await this.getNodeParameter("selector", itemIndex);
    const extractAll = await this.getNodeParameter("extractAll", itemIndex);

    if (extractAll) {
      const texts = [];
      $(selector).each((_, el) => {
        let text = $(el).text();
        if (trimWhitespace) text = text.trim();
        if (includeEmpty || text) texts.push(text);
      });
      return texts;
    } else {
      let text = $(selector).first().text();
      if (trimWhitespace) text = text.trim();
      return text;
    }
  },

  async extractAttribute($, itemIndex, includeEmpty) {
    const selector = await this.getNodeParameter("selector", itemIndex);
    const attributeName = await this.getNodeParameter("attributeName", itemIndex);
    const extractAll = await this.getNodeParameter("extractAll", itemIndex);

    if (extractAll) {
      const attrs = [];
      $(selector).each((_, el) => {
        const attr = $(el).attr(attributeName);
        if (includeEmpty || attr) attrs.push(attr || null);
      });
      return attrs;
    } else {
      return $(selector).first().attr(attributeName) || null;
    }
  },

  async extractHtml($, itemIndex, outer, includeEmpty) {
    const selector = await this.getNodeParameter("selector", itemIndex);
    const extractAll = await this.getNodeParameter("extractAll", itemIndex);

    if (extractAll) {
      const htmls = [];
      $(selector).each((_, el) => {
        const html = outer ? $.html(el) : $(el).html();
        if (includeEmpty || html) htmls.push(html || null);
      });
      return htmls;
    } else {
      const el = $(selector).first();
      return outer ? $.html(el) : el.html();
    }
  },

  async extractTable($, itemIndex) {
    const selector = await this.getNodeParameter("selector", itemIndex);
    const table = $(selector).first();

    if (!table.length) {
      return [];
    }

    // Get headers
    const headers = [];
    table.find("thead th, thead td, tr:first-child th, tr:first-child td").each((_, el) => {
      headers.push($(el).text().trim());
    });

    // If no headers found in thead, use first row
    const hasHeaders = headers.length > 0;
    const rows = [];

    // Get data rows
    const dataRows = hasHeaders
      ? table.find("tbody tr, tr:not(:first-child)")
      : table.find("tr");

    dataRows.each((_, row) => {
      const rowData = {};
      $(row).find("td, th").each((colIndex, cell) => {
        const key = headers[colIndex] || `column${colIndex}`;
        rowData[key] = $(cell).text().trim();
      });
      if (Object.keys(rowData).length > 0) {
        rows.push(rowData);
      }
    });

    return rows;
  },

  extractLinks($) {
    const links = [];
    $("a[href]").each((_, el) => {
      links.push({
        href: $(el).attr("href"),
        text: $(el).text().trim(),
        title: $(el).attr("title") || null,
      });
    });
    return links;
  },

  extractImages($) {
    const images = [];
    $("img").each((_, el) => {
      images.push({
        src: $(el).attr("src") || null,
        alt: $(el).attr("alt") || null,
        title: $(el).attr("title") || null,
        width: $(el).attr("width") || null,
        height: $(el).attr("height") || null,
      });
    });
    return images;
  },

  extractMeta($) {
    return {
      title: $("title").text().trim() || null,
      description: $('meta[name="description"]').attr("content") || null,
      keywords: $('meta[name="keywords"]').attr("content") || null,
      author: $('meta[name="author"]').attr("content") || null,
      ogTitle: $('meta[property="og:title"]').attr("content") || null,
      ogDescription: $('meta[property="og:description"]').attr("content") || null,
      ogImage: $('meta[property="og:image"]').attr("content") || null,
      ogUrl: $('meta[property="og:url"]').attr("content") || null,
      twitterCard: $('meta[name="twitter:card"]').attr("content") || null,
      twitterTitle: $('meta[name="twitter:title"]').attr("content") || null,
      twitterDescription: $('meta[name="twitter:description"]').attr("content") || null,
      twitterImage: $('meta[name="twitter:image"]').attr("content") || null,
      canonical: $('link[rel="canonical"]').attr("href") || null,
      favicon: $('link[rel="icon"], link[rel="shortcut icon"]').attr("href") || null,
    };
  },

  async countElements($, itemIndex) {
    const selector = await this.getNodeParameter("selector", itemIndex);
    return $(selector).length;
  },

  async checkExists($, itemIndex) {
    const selector = await this.getNodeParameter("selector", itemIndex);
    return $(selector).length > 0;
  },
};

module.exports = HtmlNode;
