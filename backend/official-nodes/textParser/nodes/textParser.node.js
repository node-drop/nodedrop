/**
 * Text Parser Node - Comprehensive string, number, date, and utility operations
 * Provides lodash-like utilities for workflow automation
 */

const TextParserNode = {
    displayName: "Text Parser",
    name: "textParser",
    group: ["transform"],
    version: 2,
    description: "Transform text, numbers, dates, and more",
    ai: {
        description: "Transform and manipulate strings, numbers, dates with various operations.",
        useCases: [
            "Convert text to Title Case or slugify",
            "Format numbers as currency",
            "Parse and format dates",
            "Extract text with regex"
        ],
        tags: ["text", "parser", "regex", "string", "transform", "number", "date", "format"],
        rules: [
            "Select Category first",
            "Then select Operation",
            "Define Input Field"
        ],
        complexityScore: 2
    },
    icon: "file:icon.svg",
    color: "#9C27B0",
    defaults: {
        name: "Text Parser",
    },
    inputs: ["main"],
    outputs: ["main"],
    properties: [
        // Category selector
        {
            displayName: "Category",
            name: "category",
            type: "options",
            default: "text",
            required: true,
            options: [
                { name: "Text", value: "text", description: "String manipulation operations" },
                { name: "Numbers", value: "number", description: "Number formatting and math" },
                { name: "Dates", value: "date", description: "Date formatting and manipulation" },
                { name: "Utility", value: "utility", description: "Type conversion and utilities" },
            ],
            description: "Category of operation to perform",
        },

        // TEXT OPERATIONS
        {
            displayName: "Operation",
            name: "operation",
            type: "options",
            default: "toUpperCase",
            required: true,
            displayOptions: { show: { category: ["text"] } },
            options: [
                // Case Transformations
                { name: "To Uppercase", value: "toUpperCase", description: "Convert to UPPERCASE" },
                { name: "To Lowercase", value: "toLowerCase", description: "Convert to lowercase" },
                { name: "To Title Case", value: "toTitleCase", description: "Convert To Title Case" },
                { name: "To Camel Case", value: "toCamelCase", description: "Convert to camelCase" },
                { name: "To Snake Case", value: "toSnakeCase", description: "Convert to snake_case" },
                { name: "To Kebab Case", value: "toKebabCase", description: "Convert to kebab-case" },
                { name: "Capitalize", value: "capitalize", description: "Capitalize first letter" },
                // Trimming & Padding
                { name: "Trim", value: "trim", description: "Remove whitespace from both ends" },
                { name: "Trim Start", value: "trimStart", description: "Remove whitespace from start" },
                { name: "Trim End", value: "trimEnd", description: "Remove whitespace from end" },
                { name: "Pad Start", value: "padStart", description: "Pad string at the start" },
                { name: "Pad End", value: "padEnd", description: "Pad string at the end" },
                // Replacement & Removal
                { name: "Replace", value: "replace", description: "Replace first occurrence" },
                { name: "Replace All", value: "replaceAll", description: "Replace all occurrences" },
                { name: "Regex Replace", value: "regexReplace", description: "Replace using regex" },
                { name: "Remove", value: "remove", description: "Remove all occurrences" },
                { name: "Remove Whitespace", value: "removeWhitespace", description: "Remove all whitespace" },
                { name: "Strip HTML", value: "stripHtml", description: "Remove HTML tags" },
                // Extraction
                { name: "Substring", value: "substring", description: "Extract by position" },
                { name: "Slice", value: "slice", description: "Extract slice of string" },
                { name: "Extract Between", value: "extractBetween", description: "Extract between delimiters" },
                { name: "Regex Extract", value: "regexExtract", description: "Extract regex matches" },
                { name: "Truncate", value: "truncate", description: "Truncate to length" },
                // Splitting & Joining
                { name: "Split", value: "split", description: "Split into array" },
                { name: "Join Array", value: "join", description: "Join array to string" },
                // Encoding
                { name: "URL Encode", value: "urlEncode", description: "Encode for URL" },
                { name: "URL Decode", value: "urlDecode", description: "Decode URL string" },
                { name: "Base64 Encode", value: "base64Encode", description: "Encode to Base64" },
                { name: "Base64 Decode", value: "base64Decode", description: "Decode Base64" },
                { name: "HTML Encode", value: "htmlEncode", description: "Encode HTML entities" },
                { name: "HTML Decode", value: "htmlDecode", description: "Decode HTML entities" },
                // Validation
                { name: "Contains", value: "contains", description: "Check if contains substring" },
                { name: "Starts With", value: "startsWith", description: "Check if starts with" },
                { name: "Ends With", value: "endsWith", description: "Check if ends with" },
                { name: "Regex Match", value: "regexMatch", description: "Match against regex" },
                { name: "Is Empty", value: "isEmpty", description: "Check if empty" },
                { name: "Length", value: "length", description: "Get string length" },
                // Other
                { name: "Reverse", value: "reverse", description: "Reverse the string" },
                { name: "Repeat", value: "repeat", description: "Repeat N times" },
                { name: "Slugify", value: "slugify", description: "Convert to URL slug" },
            ],
            description: "Text operation to perform",
        },

        // NUMBER OPERATIONS
        {
            displayName: "Operation",
            name: "operation",
            type: "options",
            default: "round",
            required: true,
            displayOptions: { show: { category: ["number"] } },
            options: [
                { name: "Round", value: "round", description: "Round to decimal places" },
                { name: "Floor", value: "floor", description: "Round down" },
                { name: "Ceil", value: "ceil", description: "Round up" },
                { name: "Absolute", value: "abs", description: "Absolute value" },
                { name: "Format Number", value: "formatNumber", description: "Format with locale (1,234.56)" },
                { name: "Format Currency", value: "formatCurrency", description: "Format as currency" },
                { name: "Format Percent", value: "formatPercent", description: "Format as percentage" },
                { name: "Parse Number", value: "parseNumber", description: "Parse string to number" },
                { name: "Add", value: "add", description: "Add a value" },
                { name: "Subtract", value: "subtract", description: "Subtract a value" },
                { name: "Multiply", value: "multiply", description: "Multiply by a value" },
                { name: "Divide", value: "divide", description: "Divide by a value" },
                { name: "Modulo", value: "modulo", description: "Remainder after division" },
                { name: "Power", value: "power", description: "Raise to power" },
                { name: "Min", value: "min", description: "Minimum of values" },
                { name: "Max", value: "max", description: "Maximum of values" },
            ],
            description: "Number operation to perform",
        },

        // DATE OPERATIONS
        {
            displayName: "Operation",
            name: "operation",
            type: "options",
            default: "formatDate",
            required: true,
            displayOptions: { show: { category: ["date"] } },
            options: [
                { name: "Format Date", value: "formatDate", description: "Format date to string" },
                { name: "Parse Date", value: "parseDate", description: "Parse string to ISO date" },
                { name: "Add Time", value: "addTime", description: "Add time to date" },
                { name: "Subtract Time", value: "subtractTime", description: "Subtract time from date" },
                { name: "Get Part", value: "getPart", description: "Extract year, month, day, etc." },
                { name: "Now", value: "now", description: "Get current date/time" },
                { name: "Difference", value: "difference", description: "Time between two dates" },
                { name: "Start Of", value: "startOf", description: "Start of day/week/month/year" },
                { name: "End Of", value: "endOf", description: "End of day/week/month/year" },
                { name: "Is Before", value: "isBefore", description: "Check if date is before another" },
                { name: "Is After", value: "isAfter", description: "Check if date is after another" },
            ],
            description: "Date operation to perform",
        },

        // UTILITY OPERATIONS
        {
            displayName: "Operation",
            name: "operation",
            type: "options",
            default: "defaultValue",
            required: true,
            displayOptions: { show: { category: ["utility"] } },
            options: [
                { name: "Default Value", value: "defaultValue", description: "Use default if empty/null" },
                { name: "Convert Type", value: "convertType", description: "Convert to string/number/boolean" },
                { name: "Is Null", value: "isNull", description: "Check if null or undefined" },
                { name: "Is Empty", value: "isEmptyUtil", description: "Check if empty (any type)" },
                { name: "Coalesce", value: "coalesce", description: "First non-empty value" },
                { name: "JSON Parse", value: "jsonParse", description: "Parse JSON string" },
                { name: "JSON Stringify", value: "jsonStringify", description: "Convert to JSON string" },
            ],
            description: "Utility operation to perform",
        },

        // INPUT FIELD
        {
            displayName: "Input Field",
            name: "inputField",
            type: "string",
            default: "",
            required: true,
            placeholder: "{{json.fieldName}}",
            description: "Field containing the value to manipulate",
            displayOptions: { hide: { operation: ["now"] } },
        },

        // ADVANCED OPTIONS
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
            ],
        },

        // TEXT-SPECIFIC PARAMETERS
        {
            displayName: "Search Value",
            name: "searchValue",
            type: "string",
            default: "",
            required: true,
            displayOptions: { show: { category: ["text"], operation: ["replace", "replaceAll", "remove", "contains", "startsWith", "endsWith"] } },
            description: "Value to search for",
        },
        {
            displayName: "Replace With",
            name: "replaceWith",
            type: "string",
            default: "",
            displayOptions: { show: { category: ["text"], operation: ["replace", "replaceAll", "regexReplace"] } },
            description: "Replacement value",
        },
        {
            displayName: "Regex Pattern",
            name: "regexPattern",
            type: "string",
            default: "",
            required: true,
            placeholder: "\\d+",
            displayOptions: { show: { category: ["text"], operation: ["regexMatch", "regexReplace", "regexExtract"] } },
            description: "Regular expression pattern",
        },
        {
            displayName: "Regex Flags",
            name: "regexFlags",
            type: "string",
            default: "g",
            placeholder: "gi",
            displayOptions: { show: { category: ["text"], operation: ["regexMatch", "regexReplace", "regexExtract"] } },
            description: "Regex flags (g, i, m)",
        },
        {
            displayName: "Start Position",
            name: "startPosition",
            type: "number",
            default: 0,
            displayOptions: { show: { category: ["text"], operation: ["substring", "slice"] } },
            description: "Starting position (0-based)",
        },
        {
            displayName: "End Position",
            name: "endPosition",
            type: "number",
            default: 10,
            displayOptions: { show: { category: ["text"], operation: ["substring", "slice"] } },
            description: "Ending position",
        },
        {
            displayName: "Start Delimiter",
            name: "startDelimiter",
            type: "string",
            default: "",
            required: true,
            displayOptions: { show: { category: ["text"], operation: ["extractBetween"] } },
            description: "Starting delimiter",
        },
        {
            displayName: "End Delimiter",
            name: "endDelimiter",
            type: "string",
            default: "",
            required: true,
            displayOptions: { show: { category: ["text"], operation: ["extractBetween"] } },
            description: "Ending delimiter",
        },
        {
            displayName: "Length",
            name: "length",
            type: "number",
            default: 50,
            displayOptions: { show: { category: ["text"], operation: ["truncate", "padStart", "padEnd"] } },
            description: "Target length",
        },
        {
            displayName: "Pad Character",
            name: "padChar",
            type: "string",
            default: " ",
            displayOptions: { show: { category: ["text"], operation: ["padStart", "padEnd"] } },
            description: "Character to pad with",
        },
        {
            displayName: "Separator",
            name: "separator",
            type: "string",
            default: ",",
            displayOptions: { show: { category: ["text"], operation: ["split", "join"] } },
            description: "Separator for split/join",
        },
        {
            displayName: "Truncate Suffix",
            name: "truncateSuffix",
            type: "string",
            default: "...",
            displayOptions: { show: { category: ["text"], operation: ["truncate"] } },
            description: "Suffix when truncating",
        },
        {
            displayName: "Repeat Count",
            name: "repeatCount",
            type: "number",
            default: 2,
            displayOptions: { show: { category: ["text"], operation: ["repeat"] } },
            description: "Times to repeat",
        },

        // NUMBER-SPECIFIC PARAMETERS
        {
            displayName: "Decimal Places",
            name: "decimals",
            type: "number",
            default: 2,
            displayOptions: { show: { category: ["number"], operation: ["round", "formatNumber", "formatCurrency", "formatPercent"] } },
            description: "Number of decimal places",
        },
        {
            displayName: "Locale",
            name: "locale",
            type: "string",
            default: "en-US",
            placeholder: "en-US, de-DE, ja-JP",
            displayOptions: { show: { category: ["number"], operation: ["formatNumber", "formatCurrency", "formatPercent"] } },
            description: "Locale for formatting",
        },
        {
            displayName: "Currency",
            name: "currency",
            type: "string",
            default: "USD",
            placeholder: "USD, EUR, GBP",
            displayOptions: { show: { category: ["number"], operation: ["formatCurrency"] } },
            description: "Currency code (ISO 4217)",
        },
        {
            displayName: "Math Value",
            name: "mathValue",
            type: "number",
            default: 0,
            required: true,
            displayOptions: { show: { category: ["number"], operation: ["add", "subtract", "multiply", "divide", "modulo", "power"] } },
            description: "Value for math operation",
        },
        {
            displayName: "Compare Field",
            name: "compareField",
            type: "string",
            default: "",
            placeholder: "{{json.otherField}}",
            displayOptions: { show: { category: ["number"], operation: ["min", "max"] } },
            description: "Field to compare with",
        },

        // DATE-SPECIFIC PARAMETERS
        {
            displayName: "Output Format",
            name: "outputFormat",
            type: "string",
            default: "YYYY-MM-DD",
            placeholder: "YYYY-MM-DD HH:mm:ss",
            displayOptions: { show: { category: ["date"], operation: ["formatDate", "now"] } },
            description: "Date format (YYYY, MM, DD, HH, mm, ss)",
        },
        {
            displayName: "Amount",
            name: "dateAmount",
            type: "number",
            default: 1,
            required: true,
            displayOptions: { show: { category: ["date"], operation: ["addTime", "subtractTime"] } },
            description: "Amount of time",
        },
        {
            displayName: "Unit",
            name: "dateUnit",
            type: "options",
            default: "days",
            required: true,
            displayOptions: { show: { category: ["date"], operation: ["addTime", "subtractTime", "difference", "startOf", "endOf"] } },
            options: [
                { name: "Seconds", value: "seconds" },
                { name: "Minutes", value: "minutes" },
                { name: "Hours", value: "hours" },
                { name: "Days", value: "days" },
                { name: "Weeks", value: "weeks" },
                { name: "Months", value: "months" },
                { name: "Years", value: "years" },
            ],
            description: "Time unit",
        },
        {
            displayName: "Date Part",
            name: "datePart",
            type: "options",
            default: "year",
            required: true,
            displayOptions: { show: { category: ["date"], operation: ["getPart"] } },
            options: [
                { name: "Year", value: "year" },
                { name: "Month", value: "month" },
                { name: "Day", value: "day" },
                { name: "Hour", value: "hour" },
                { name: "Minute", value: "minute" },
                { name: "Second", value: "second" },
                { name: "Day of Week", value: "dayOfWeek" },
                { name: "Timestamp (ms)", value: "timestamp" },
            ],
            description: "Part of date to extract",
        },
        {
            displayName: "Compare Date Field",
            name: "compareDateField",
            type: "string",
            default: "",
            required: true,
            placeholder: "{{json.endDate}}",
            displayOptions: { show: { category: ["date"], operation: ["difference", "isBefore", "isAfter"] } },
            description: "Date field to compare with",
        },

        // UTILITY-SPECIFIC PARAMETERS
        {
            displayName: "Default Value",
            name: "defaultValue",
            type: "string",
            default: "",
            displayOptions: { show: { category: ["utility"], operation: ["defaultValue"] } },
            description: "Value to use if empty/null",
        },
        {
            displayName: "Target Type",
            name: "targetType",
            type: "options",
            default: "string",
            required: true,
            displayOptions: { show: { category: ["utility"], operation: ["convertType"] } },
            options: [
                { name: "String", value: "string" },
                { name: "Number", value: "number" },
                { name: "Boolean", value: "boolean" },
                { name: "Integer", value: "integer" },
            ],
            description: "Type to convert to",
        },
        {
            displayName: "Coalesce Fields",
            name: "coalesceFields",
            type: "string",
            default: "",
            required: true,
            placeholder: "field1, field2, field3",
            displayOptions: { show: { category: ["utility"], operation: ["coalesce"] } },
            description: "Comma-separated fields (returns first non-empty)",
        },
    ],

    execute: async function (inputData) {
        const items = inputData.main?.[0] || [];
        const itemsToProcess = items.length > 0 ? items : [{ json: {} }];

        const category = await this.getNodeParameter("category");
        const operation = await this.getNodeParameter("operation");
        const inputField = await this.getNodeParameter("inputField");
        const options = (await this.getNodeParameter("options")) || {};
        const outputField = options.outputField || "result";

        // Helper functions
        const resolveExpression = (expr, json) => {
            if (typeof expr === 'string' && expr.includes('{{')) {
                return expr.replace(/\{\{json\.(\w+)\}\}/g, (_, field) => json[field] ?? '');
            }
            return expr;
        };

        const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

        const parseDate = (val) => {
            if (val instanceof Date) return val;
            if (typeof val === 'number') return new Date(val);
            const parsed = new Date(val);
            if (isNaN(parsed.getTime())) throw new Error(`Invalid date: ${val}`);
            return parsed;
        };

        const formatDateStr = (date, format) => {
            const pad = (n) => n.toString().padStart(2, '0');
            return format
                .replace('YYYY', date.getFullYear().toString())
                .replace('MM', pad(date.getMonth() + 1))
                .replace('DD', pad(date.getDate()))
                .replace('HH', pad(date.getHours()))
                .replace('mm', pad(date.getMinutes()))
                .replace('ss', pad(date.getSeconds()));
        };

        const results = [];

        for (const item of itemsToProcess) {
            try {
                let inputValue = resolveExpression(inputField, item.json);
                let result;

                // TEXT OPERATIONS
                if (category === 'text') {
                    const str = String(inputValue || '');
                    result = await this.executeTextOperation(operation, str, item.json);
                }
                // NUMBER OPERATIONS
                else if (category === 'number') {
                    result = await this.executeNumberOperation(operation, inputValue, item.json);
                }
                // DATE OPERATIONS
                else if (category === 'date') {
                    result = await this.executeDateOperation(operation, inputValue, item.json, parseDate, formatDateStr);
                }
                // UTILITY OPERATIONS
                else if (category === 'utility') {
                    result = await this.executeUtilityOperation(operation, inputValue, item.json, isEmpty);
                }

                results.push({ json: { ...item.json, [outputField]: result } });
            } catch (error) {
                this.logger.error(`[Text Parser] Error: ${error.message}`);
                results.push({ json: { ...item.json, [outputField]: null, error: error.message } });
            }
        }

        return [{ main: results }];
    },

    // TEXT OPERATIONS HANDLER
    async executeTextOperation(operation, str) {
        switch (operation) {
            case "toUpperCase": return str.toUpperCase();
            case "toLowerCase": return str.toLowerCase();
            case "toTitleCase": return str.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
            case "toCamelCase": return str.toLowerCase().replace(/[^a-zA-Z0-9]+(.)/g, (m, chr) => chr.toUpperCase());
            case "toSnakeCase": return str.replace(/\W+/g, ' ').split(/ |\B(?=[A-Z])/).map(w => w.toLowerCase()).join('_');
            case "toKebabCase": return str.replace(/\W+/g, ' ').split(/ |\B(?=[A-Z])/).map(w => w.toLowerCase()).join('-');
            case "capitalize": return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
            case "trim": return str.trim();
            case "trimStart": return str.trimStart();
            case "trimEnd": return str.trimEnd();
            case "padStart": {
                const length = await this.getNodeParameter("length");
                const padChar = await this.getNodeParameter("padChar");
                return str.padStart(length, padChar);
            }
            case "padEnd": {
                const length = await this.getNodeParameter("length");
                const padChar = await this.getNodeParameter("padChar");
                return str.padEnd(length, padChar);
            }
            case "replace": {
                const search = await this.getNodeParameter("searchValue");
                const replace = await this.getNodeParameter("replaceWith");
                return str.replace(search, replace);
            }
            case "replaceAll": {
                const search = await this.getNodeParameter("searchValue");
                const replace = await this.getNodeParameter("replaceWith");
                return str.split(search).join(replace);
            }
            case "regexReplace": {
                const pattern = await this.getNodeParameter("regexPattern");
                const flags = await this.getNodeParameter("regexFlags");
                const replace = await this.getNodeParameter("replaceWith");
                return str.replace(new RegExp(pattern, flags), replace);
            }
            case "remove": {
                const search = await this.getNodeParameter("searchValue");
                return str.split(search).join('');
            }
            case "removeWhitespace": return str.replace(/\s+/g, '');
            case "stripHtml": return str.replace(/<[^>]*>/g, '');
            case "substring": {
                const start = await this.getNodeParameter("startPosition");
                const end = await this.getNodeParameter("endPosition");
                return str.substring(start, end);
            }
            case "slice": {
                const start = await this.getNodeParameter("startPosition");
                const end = await this.getNodeParameter("endPosition");
                return str.slice(start, end);
            }
            case "extractBetween": {
                const startDelim = await this.getNodeParameter("startDelimiter");
                const endDelim = await this.getNodeParameter("endDelimiter");
                const startIdx = str.indexOf(startDelim);
                if (startIdx === -1) return '';
                const start = startIdx + startDelim.length;
                const endIdx = str.indexOf(endDelim, start);
                return endIdx !== -1 ? str.substring(start, endIdx) : str.substring(start);
            }
            case "regexExtract": {
                const pattern = await this.getNodeParameter("regexPattern");
                const flags = await this.getNodeParameter("regexFlags");
                return str.match(new RegExp(pattern, flags)) || [];
            }
            case "truncate": {
                const length = await this.getNodeParameter("length");
                const suffix = await this.getNodeParameter("truncateSuffix");
                return str.length > length ? str.substring(0, length - suffix.length) + suffix : str;
            }
            case "split": {
                const sep = await this.getNodeParameter("separator");
                return str.split(sep);
            }
            case "join": {
                const sep = await this.getNodeParameter("separator");
                return Array.isArray(str) ? str.join(sep) : str;
            }
            case "urlEncode": return encodeURIComponent(str);
            case "urlDecode": return decodeURIComponent(str);
            case "base64Encode": return Buffer.from(str).toString('base64');
            case "base64Decode": return Buffer.from(str, 'base64').toString('utf-8');
            case "htmlEncode": return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
            case "htmlDecode": return str.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
            case "contains": {
                const search = await this.getNodeParameter("searchValue");
                return str.includes(search);
            }
            case "startsWith": {
                const search = await this.getNodeParameter("searchValue");
                return str.startsWith(search);
            }
            case "endsWith": {
                const search = await this.getNodeParameter("searchValue");
                return str.endsWith(search);
            }
            case "regexMatch": {
                const pattern = await this.getNodeParameter("regexPattern");
                const flags = await this.getNodeParameter("regexFlags");
                return new RegExp(pattern, flags).test(str);
            }
            case "isEmpty": return str.trim().length === 0;
            case "length": return str.length;
            case "reverse": return str.split('').reverse().join('');
            case "repeat": {
                const count = await this.getNodeParameter("repeatCount");
                return str.repeat(count);
            }
            case "slugify": return str.toLowerCase().trim().replace(/[^\w\s-]/g, '').replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '');
            default: return str;
        }
    },

    // NUMBER OPERATIONS HANDLER
    async executeNumberOperation(operation, value, json) {
        const num = Number(value);
        if (isNaN(num) && operation !== 'parseNumber') {
            throw new Error(`Value "${value}" is not a valid number`);
        }

        switch (operation) {
            case "round": {
                const decimals = await this.getNodeParameter("decimals");
                const factor = Math.pow(10, decimals);
                return Math.round(num * factor) / factor;
            }
            case "floor": return Math.floor(num);
            case "ceil": return Math.ceil(num);
            case "abs": return Math.abs(num);
            case "formatNumber": {
                const locale = await this.getNodeParameter("locale");
                const decimals = await this.getNodeParameter("decimals");
                return new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(num);
            }
            case "formatCurrency": {
                const locale = await this.getNodeParameter("locale");
                const currency = await this.getNodeParameter("currency");
                const decimals = await this.getNodeParameter("decimals");
                return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(num);
            }
            case "formatPercent": {
                const locale = await this.getNodeParameter("locale");
                const decimals = await this.getNodeParameter("decimals");
                return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(num);
            }
            case "parseNumber": {
                const parsed = parseFloat(String(value).replace(/[^\d.-]/g, ''));
                return isNaN(parsed) ? 0 : parsed;
            }
            case "add": return num + (await this.getNodeParameter("mathValue"));
            case "subtract": return num - (await this.getNodeParameter("mathValue"));
            case "multiply": return num * (await this.getNodeParameter("mathValue"));
            case "divide": {
                const divisor = await this.getNodeParameter("mathValue");
                if (divisor === 0) throw new Error("Cannot divide by zero");
                return num / divisor;
            }
            case "modulo": return num % (await this.getNodeParameter("mathValue"));
            case "power": return Math.pow(num, await this.getNodeParameter("mathValue"));
            case "min": {
                const compareField = await this.getNodeParameter("compareField");
                const compareVal = Number(compareField.replace(/\{\{json\.(\w+)\}\}/g, (_, f) => json[f] ?? 0));
                return Math.min(num, compareVal);
            }
            case "max": {
                const compareField = await this.getNodeParameter("compareField");
                const compareVal = Number(compareField.replace(/\{\{json\.(\w+)\}\}/g, (_, f) => json[f] ?? 0));
                return Math.max(num, compareVal);
            }
            default: return num;
        }
    },

    // DATE OPERATIONS HANDLER
    async executeDateOperation(operation, value, json, parseDate, formatDateStr) {
        const ms = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000, weeks: 604800000, months: 2592000000, years: 31536000000 };

        switch (operation) {
            case "formatDate": {
                const format = await this.getNodeParameter("outputFormat");
                return formatDateStr(parseDate(value), format);
            }
            case "parseDate": return parseDate(value).toISOString();
            case "addTime": {
                const amount = await this.getNodeParameter("dateAmount");
                const unit = await this.getNodeParameter("dateUnit");
                const date = parseDate(value);
                date.setTime(date.getTime() + amount * (ms[unit] || ms.days));
                return date.toISOString();
            }
            case "subtractTime": {
                const amount = await this.getNodeParameter("dateAmount");
                const unit = await this.getNodeParameter("dateUnit");
                const date = parseDate(value);
                date.setTime(date.getTime() - amount * (ms[unit] || ms.days));
                return date.toISOString();
            }
            case "getPart": {
                const part = await this.getNodeParameter("datePart");
                const date = parseDate(value);
                const parts = {
                    year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(),
                    hour: date.getHours(), minute: date.getMinutes(), second: date.getSeconds(),
                    dayOfWeek: date.getDay(), timestamp: date.getTime()
                };
                return parts[part];
            }
            case "now": {
                const format = await this.getNodeParameter("outputFormat");
                return formatDateStr(new Date(), format);
            }
            case "difference": {
                const compareField = await this.getNodeParameter("compareDateField");
                const unit = await this.getNodeParameter("dateUnit");
                const date1 = parseDate(value);
                const compareVal = compareField.replace(/\{\{json\.(\w+)\}\}/g, (_, f) => json[f] ?? '');
                const date2 = parseDate(compareVal);
                return Math.floor(Math.abs(date2.getTime() - date1.getTime()) / (ms[unit] || ms.days));
            }
            case "startOf": {
                const unit = await this.getNodeParameter("dateUnit");
                const date = parseDate(value);
                if (unit === 'days') date.setHours(0, 0, 0, 0);
                else if (unit === 'months') { date.setDate(1); date.setHours(0, 0, 0, 0); }
                else if (unit === 'years') { date.setMonth(0, 1); date.setHours(0, 0, 0, 0); }
                else if (unit === 'weeks') { date.setDate(date.getDate() - date.getDay()); date.setHours(0, 0, 0, 0); }
                return date.toISOString();
            }
            case "endOf": {
                const unit = await this.getNodeParameter("dateUnit");
                const date = parseDate(value);
                if (unit === 'days') date.setHours(23, 59, 59, 999);
                else if (unit === 'months') { date.setMonth(date.getMonth() + 1, 0); date.setHours(23, 59, 59, 999); }
                else if (unit === 'years') { date.setMonth(11, 31); date.setHours(23, 59, 59, 999); }
                else if (unit === 'weeks') { date.setDate(date.getDate() + (6 - date.getDay())); date.setHours(23, 59, 59, 999); }
                return date.toISOString();
            }
            case "isBefore": {
                const compareField = await this.getNodeParameter("compareDateField");
                const compareVal = compareField.replace(/\{\{json\.(\w+)\}\}/g, (_, f) => json[f] ?? '');
                return parseDate(value).getTime() < parseDate(compareVal).getTime();
            }
            case "isAfter": {
                const compareField = await this.getNodeParameter("compareDateField");
                const compareVal = compareField.replace(/\{\{json\.(\w+)\}\}/g, (_, f) => json[f] ?? '');
                return parseDate(value).getTime() > parseDate(compareVal).getTime();
            }
            default: return value;
        }
    },

    // UTILITY OPERATIONS HANDLER
    async executeUtilityOperation(operation, value, json, isEmpty) {
        switch (operation) {
            case "defaultValue": {
                const defaultVal = await this.getNodeParameter("defaultValue");
                return isEmpty(value) ? defaultVal : value;
            }
            case "convertType": {
                const targetType = await this.getNodeParameter("targetType");
                switch (targetType) {
                    case "string": return String(value ?? '');
                    case "number": return Number(value) || 0;
                    case "boolean": return Boolean(value);
                    case "integer": return parseInt(value, 10) || 0;
                    default: return value;
                }
            }
            case "isNull": return value === null || value === undefined;
            case "isEmptyUtil": return isEmpty(value);
            case "coalesce": {
                const fields = (await this.getNodeParameter("coalesceFields")).split(',').map(f => f.trim()).filter(f => f);
                for (const field of fields) {
                    const val = json[field];
                    if (!isEmpty(val)) return val;
                }
                return null;
            }
            case "jsonParse": return typeof value === 'string' ? JSON.parse(value) : value;
            case "jsonStringify": return JSON.stringify(value);
            default: return value;
        }
    },
};

module.exports = TextParserNode;
