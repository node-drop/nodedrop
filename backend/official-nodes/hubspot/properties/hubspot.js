module.exports = {

  properties: [
    {
      displayName: "HubSpot API",
      name: "authentication",
      type: "credential",
      required: true,
      default: "",
      description: "Select HubSpot API credentials",
      placeholder: "Select HubSpot API credentials...",
      allowedTypes: ["hubspot"],
    },
    {
      displayName: "Resource",
      name: "resource",
      type: "options",
      required: true,
      default: "contact",
      description: "The HubSpot resource to operate on",
      options: [
        {
          name: "Contact",
          value: "contact",
          description: "Manage contacts",
        },
        {
          name: "Company",
          value: "company",
          description: "Manage companies",
        },
        {
          name: "Deal",
          value: "deal",
          description: "Manage deals",
        },
        {
          name: "Pipeline",
          value: "pipeline",
          description: "Manage pipelines and stages",
        },
        {
          name: "Custom Object",
          value: "customObject",
          description: "Manage custom objects",
        },
        {
          name: "Association",
          value: "association",
          description: "Create/delete associations between objects",
        },
        {
          name: "Search",
          value: "search",
          description: "Search across objects",
        },
      ],
      onchange: [
        {
          action: "setNodeParameter",
          target: "operation",
          value: "",
        },
      ],
    },

    // Contact Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["contact"],
        },
      },
      default: "",
      options: [
        {
          name: "Create",
          value: "create",
          description: "Create a new contact",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a contact by ID or email",
        },
        {
          name: "Update",
          value: "update",
          description: "Update a contact",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a contact",
        },
        {
          name: "List",
          value: "list",
          description: "List contacts with pagination",
        },
        {
          name: "Search",
          value: "search",
          description: "Search contacts by properties",
        },
        {
          name: "Batch Create",
          value: "batchCreate",
          description: "Create multiple contacts",
        },
        {
          name: "Batch Update",
          value: "batchUpdate",
          description: "Update multiple contacts",
        },
      ],
    },

    // Company Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["company"],
        },
      },
      default: "",
      options: [
        {
          name: "Create",
          value: "create",
          description: "Create a new company",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a company by ID or domain",
        },
        {
          name: "Update",
          value: "update",
          description: "Update a company",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a company",
        },
        {
          name: "List",
          value: "list",
          description: "List companies",
        },
        {
          name: "Search",
          value: "search",
          description: "Search companies",
        },
        {
          name: "Batch Create",
          value: "batchCreate",
          description: "Create multiple companies",
        },
        {
          name: "Batch Update",
          value: "batchUpdate",
          description: "Update multiple companies",
        },
      ],
    },

    // Deal Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["deal"],
        },
      },
      default: "",
      options: [
        {
          name: "Create",
          value: "create",
          description: "Create a new deal",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a deal by ID",
        },
        {
          name: "Update",
          value: "update",
          description: "Update a deal",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a deal",
        },
        {
          name: "List",
          value: "list",
          description: "List deals",
        },
        {
          name: "Search",
          value: "search",
          description: "Search deals",
        },
        {
          name: "Batch Create",
          value: "batchCreate",
          description: "Create multiple deals",
        },
        {
          name: "Batch Update",
          value: "batchUpdate",
          description: "Update multiple deals",
        },
      ],
    },

    // Pipeline Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["pipeline"],
        },
      },
      default: "",
      options: [
        {
          name: "List Pipelines",
          value: "list",
          description: "List all pipelines",
        },
        {
          name: "Get Pipeline",
          value: "get",
          description: "Get a specific pipeline",
        },
        {
          name: "Get Stages",
          value: "getStages",
          description: "Get stages for a pipeline",
        },
      ],
    },

    // Custom Object Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["customObject"],
        },
      },
      default: "",
      options: [
        {
          name: "Create",
          value: "create",
          description: "Create a custom object",
        },
        {
          name: "Get",
          value: "get",
          description: "Get a custom object",
        },
        {
          name: "Update",
          value: "update",
          description: "Update a custom object",
        },
        {
          name: "Delete",
          value: "delete",
          description: "Delete a custom object",
        },
        {
          name: "List",
          value: "list",
          description: "List custom objects",
        },
      ],
    },

    // Association Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["association"],
        },
      },
      default: "",
      options: [
        {
          name: "Create Association",
          value: "create",
          description: "Create an association between objects",
        },
        {
          name: "Delete Association",
          value: "delete",
          description: "Delete an association",
        },
        {
          name: "List Associations",
          value: "list",
          description: "List associations for an object",
        },
      ],
    },

    // Search Operations
    {
      displayName: "Operation",
      name: "operation",
      type: "options",
      required: true,
      displayOptions: {
        show: {
          resource: ["search"],
        },
      },
      default: "",
      options: [
        {
          name: "Search",
          value: "search",
          description: "Search across objects",
        },
      ],
    },

    // Common fields for all resources
    {
      displayName: "Object ID",
      name: "objectId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "123456 or {{json.id}}",
      description: "The ID of the object to operate on",
      displayOptions: {
        show: {
          operation: ["get", "update", "delete"],
        },
      },
    },
    {
      displayName: "Email",
      name: "email",
      type: "expression",
      required: true,
      default: "",
      placeholder: "[email] or {{json.email}}",
      description: "Email address (for contact lookup)",
      displayOptions: {
        show: {
          resource: ["contact"],
          operation: ["get"],
        },
      },
    },
    {
      displayName: "Domain",
      name: "domain",
      type: "expression",
      required: true,
      default: "",
      placeholder: "example.com or {{json.domain}}",
      description: "Company domain (for company lookup)",
      displayOptions: {
        show: {
          resource: ["company"],
          operation: ["get"],
        },
      },
    },
    {
      displayName: "Properties Mode",
      name: "propertiesMode",
      type: "options",
      default: "keyValue",
      description: "Choose how to define properties",
      displayOptions: {
        show: {
          operation: ["create", "update"],
        },
      },
      options: [
        {
          name: "Key-Value Pairs",
          value: "keyValue",
          description: "Define properties using key-value pairs",
        },
        {
          name: "JSON",
          value: "json",
          description: "Write JSON directly",
        },
      ],
    },
    {
      displayName: "Properties",
      name: "propertiesKeyValue",
      type: "collection",
      required: true,
      default: [],
      description: "Define object properties",
      displayOptions: {
        show: {
          operation: ["create", "update"],
          propertiesMode: ["keyValue"],
          resource: ["contact"],
        },
      },
      typeOptions: {
        multipleValues: true,
        multipleValueButtonText: "Add Property",
      },
      component: "RepeatingField",
      componentProps: {
        compact: false,
        fields: [
          {
            displayName: "Property Name",
            name: "key",
            type: "options",
            required: true,
            default: "",
            description: "Select contact property",
            options: [
              { name: "First Name", value: "firstname" },
              { name: "Last Name", value: "lastname" },
              { name: "Email", value: "email" },
              { name: "Phone", value: "phone" },
              { name: "Mobile Phone", value: "mobilephone" },
              { name: "Company", value: "company" },
              { name: "Website", value: "website" },
              { name: "Lifecycle Stage", value: "lifecyclestage" },
              { name: "Lead Status", value: "leadstatus" },
              { name: "Address", value: "address" },
              { name: "City", value: "city" },
              { name: "State", value: "state" },
              { name: "Zip Code", value: "zip" },
              { name: "Country", value: "country" },
            ],
            typeOptions: {
              searchable: true,
            },
          },
          {
            displayName: "Property Value",
            name: "value",
            type: "expression",
            required: true,
            default: "",
            placeholder: "e.g., John or {{json.firstName}}",
            description: "Property value or expression",
          },
        ],
      },
    },
    {
      displayName: "Properties",
      name: "propertiesKeyValue",
      type: "collection",
      required: true,
      default: [],
      description: "Define object properties",
      displayOptions: {
        show: {
          operation: ["create", "update"],
          propertiesMode: ["keyValue"],
          resource: ["company"],
        },
      },
      typeOptions: {
        multipleValues: true,
        multipleValueButtonText: "Add Property",
      },
      component: "RepeatingField",
      componentProps: {
        compact: false,
        fields: [
          {
            displayName: "Property Name",
            name: "key",
            type: "options",
            required: true,
            default: "",
            description: "Select company property",
            options: [
              { name: "Company Name", value: "name" },
              { name: "Domain", value: "domain" },
              { name: "Industry", value: "industry" },
              { name: "Number of Employees", value: "numberofemployees" },
              { name: "Annual Revenue", value: "annualrevenue" },
              { name: "Lifecycle Stage", value: "lifecyclestage" },
              { name: "Description", value: "description" },
              { name: "Phone", value: "phone" },
              { name: "Website", value: "website" },
              { name: "Address", value: "address" },
              { name: "City", value: "city" },
              { name: "State", value: "state" },
              { name: "Zip Code", value: "zip" },
              { name: "Country", value: "country" },
            ],
            typeOptions: {
              searchable: true,
            },
          },
          {
            displayName: "Property Value",
            name: "value",
            type: "expression",
            required: true,
            default: "",
            placeholder: "e.g., Acme Corp or {{json.companyName}}",
            description: "Property value or expression",
          },
        ],
      },
    },
    {
      displayName: "Properties",
      name: "propertiesKeyValue",
      type: "collection",
      required: true,
      default: [],
      description: "Define object properties",
      displayOptions: {
        show: {
          operation: ["create", "update"],
          propertiesMode: ["keyValue"],
          resource: ["deal"],
        },
      },
      typeOptions: {
        multipleValues: true,
        multipleValueButtonText: "Add Property",
      },
      component: "RepeatingField",
      componentProps: {
        compact: false,
        fields: [
          {
            displayName: "Property Name",
            name: "key",
            type: "options",
            required: true,
            default: "",
            description: "Select deal property",
            options: [
              { name: "Deal Name", value: "dealname" },
              { name: "Deal Stage", value: "dealstage" },
              { name: "Pipeline", value: "pipeline" },
              { name: "Amount", value: "amount" },
              { name: "Close Date", value: "closedate" },
              { name: "Deal Type", value: "dealtype" },
              { name: "Description", value: "description" },
              { name: "Probability", value: "probability" },
            ],
            typeOptions: {
              searchable: true,
            },
          },
          {
            displayName: "Property Value",
            name: "value",
            type: "expression",
            required: true,
            default: "",
            placeholder: "e.g., 50000 or {{json.dealAmount}}",
            description: "Property value or expression",
          },
        ],
      },
    },
    {
      displayName: "Properties",
      name: "propertiesKeyValue",
      type: "collection",
      required: true,
      default: [],
      description: "Define object properties",
      displayOptions: {
        show: {
          operation: ["create", "update"],
          propertiesMode: ["keyValue"],
          resource: ["customObject"],
        },
      },
      typeOptions: {
        multipleValues: true,
        multipleValueButtonText: "Add Property",
      },
      component: "RepeatingField",
      componentProps: {
        compact: false,
        fields: [
          {
            displayName: "Property Name",
            name: "key",
            type: "string",
            required: true,
            default: "",
            placeholder: "e.g., name, description",
            description: "Custom object property name",
          },
          {
            displayName: "Property Value",
            name: "value",
            type: "expression",
            required: true,
            default: "",
            placeholder: "e.g., My Value or {{json.value}}",
            description: "Property value or expression",
          },
        ],
      },
    },
    {
      displayName: "Properties (JSON)",
      name: "propertiesJson",
      type: "json",
      required: true,
      default: "{}",
      placeholder: '{"firstname": "John", "lastname": "Doe", "email": "[email]"}',
      description: "Object properties as JSON",
      displayOptions: {
        show: {
          operation: ["create", "update"],
          propertiesMode: ["json"],
        },
      },
    },
    {
      displayName: "Inputs",
      name: "inputs",
      type: "json",
      required: true,
      default: "[]",
      placeholder: '[{"properties": {"firstname": "John"}}, {"properties": {"firstname": "Jane"}}]',
      description: "Array of objects for batch operations",
      displayOptions: {
        show: {
          operation: ["batchCreate", "batchUpdate"],
        },
      },
    },
    {
      displayName: "Pipeline ID",
      name: "pipelineId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "default or {{json.pipelineId}}",
      description: "Pipeline ID",
      displayOptions: {
        show: {
          resource: ["pipeline"],
          operation: ["get", "getStages"],
        },
      },
    },
    {
      displayName: "Object Type",
      name: "objectType",
      type: "expression",
      required: true,
      default: "",
      placeholder: "contacts or {{json.objectType}}",
      description: "Object type (contacts, companies, deals, etc.)",
      displayOptions: {
        show: {
          resource: ["customObject"],
        },
      },
    },
    {
      displayName: "From Object Type",
      name: "fromObjectType",
      type: "expression",
      required: true,
      default: "",
      placeholder: "contacts",
      description: "Source object type",
      displayOptions: {
        show: {
          resource: ["association"],
        },
      },
    },
    {
      displayName: "From Object ID",
      name: "fromObjectId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "123456",
      description: "Source object ID",
      displayOptions: {
        show: {
          resource: ["association"],
        },
      },
    },
    {
      displayName: "To Object Type",
      name: "toObjectType",
      type: "expression",
      required: true,
      default: "",
      placeholder: "companies",
      description: "Target object type",
      displayOptions: {
        show: {
          resource: ["association"],
        },
      },
    },
    {
      displayName: "To Object ID",
      name: "toObjectId",
      type: "expression",
      required: true,
      default: "",
      placeholder: "654321",
      description: "Target object ID",
      displayOptions: {
        show: {
          resource: ["association"],
        },
      },
    },
    {
      displayName: "Association Type",
      name: "associationType",
      type: "expression",
      default: "contact_to_company",
      placeholder: "contact_to_company",
      description: "Type of association",
      displayOptions: {
        show: {
          resource: ["association"],
        },
      },
    },
    {
      displayName: "Filter",
      name: "filter",
      type: "json",
      default: "{}",
      placeholder: '{"propertyName": "firstname", "operator": "EQ", "value": "John"}',
      description: "Search filter",
      displayOptions: {
        show: {
          operation: ["search"],
        },
      },
    },
    {
      displayName: "Limit",
      name: "limit",
      type: "number",
      default: 10,
      description: "Number of results to return",
      displayOptions: {
        show: {
          operation: ["list", "search"],
        },
      },
    },
    {
      displayName: "After",
      name: "after",
      type: "expression",
      default: "",
      placeholder: "pagination_token",
      description: "Pagination token for next page",
      displayOptions: {
        show: {
          operation: ["list"],
        },
      },
    },
    {
      displayName: "Properties to Return",
      name: "propertiesReturn",
      type: "json",
      default: "[]",
      placeholder: '["firstname", "lastname", "email"]',
      description: "Specific properties to return (empty = all)",
      displayOptions: {
        show: {
          operation: ["get", "list", "search"],
        },
      },
    },
    {
      displayName: "Options",
      name: "options",
      type: "collection",
      default: {},
      placeholder: "Add Option",
      description: "Additional options",
      options: [
        {
          displayName: "Timeout (ms)",
          name: "timeout",
          type: "number",
          default: 30000,
          description: "Request timeout in milliseconds",
        },
        {
          displayName: "Max Retries",
          name: "maxRetries",
          type: "number",
          default: 3,
          description: "Number of retry attempts",
        },
        {
          displayName: "Retry Delay (ms)",
          name: "retryDelay",
          type: "number",
          default: 1000,
          description: "Initial delay between retries",
        },
      ],
    },
  ],
};
