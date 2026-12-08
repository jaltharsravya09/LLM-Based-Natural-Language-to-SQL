/**
 * Builds the prompt for the LLM based on user question and database schema.
 * @param {string} naturalLanguageQuery - The user's question
 * @param {string} tableName - The name of the table to query
 * @param {string[]} columns - Array of column names in the table
 */
function buildPrompt(naturalLanguageQuery, tableName = 'students', columns = ['id', 'name', 'department', 'marks']) {
    const schemaInfo = `Table: ${tableName}
Columns: ${columns.join(', ')}`;

    const instructions = `Convert the following natural language question into SQL.
${schemaInfo}

Return ONLY the SQL query, without markdown formatting, code blocks, or any additional explanation.

Question:
"${naturalLanguageQuery}"`;

    return instructions;
}

module.exports = {
    buildPrompt
};
