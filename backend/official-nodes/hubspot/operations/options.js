module.exports = {

  /**
   * Get property options based on selected resource
   */
  getPropertyOptions() {
    const resource = this.getNodeParameter("resource");

    const propertiesByResource = {
      contact: [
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
      company: [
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
      deal: [
        { name: "Deal Name", value: "dealname" },
        { name: "Deal Stage", value: "dealstage" },
        { name: "Pipeline", value: "pipeline" },
        { name: "Amount", value: "amount" },
        { name: "Close Date", value: "closedate" },
        { name: "Deal Type", value: "dealtype" },
        { name: "Description", value: "description" },
        { name: "Probability", value: "probability" },
      ],
      customObject: [
        { name: "Name", value: "name" },
        { name: "Description", value: "description" },
      ],
    };

    return propertiesByResource[resource] || [];
  },
};
