const { OpenAI } = require('openai');
require('dotenv').config();

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

/**
 * Basic mock LLM for testing without a valid API key.
 * It uses simple regex to guess the intended query.
 */
function mockFallbackLLM(prompt) {
    console.log("--- USING MOCK FALLBACK LLM ---");
    
    // Extract table name from prompt
    const tableMatch = prompt.match(/Table: (.*)/);
    const tableName = tableMatch ? tableMatch[1].trim() : 'students';
    
    // Extract columns from prompt
    const columnsMatch = prompt.match(/Columns: (.*)/);
    const columns = columnsMatch ? columnsMatch[1].split(',').map(c => c.trim()) : ['id', 'name'];
    
    // Extract user question from prompt
    const questionMatch = prompt.match(/Question:\n"(.*)"/is);
    const question = questionMatch ? questionMatch[1] : prompt;
    const lowerQ = question.toLowerCase();
    const cleanQ = lowerQ.replace(/[?'",.]/g, '');
    
    if (lowerQ.includes("insert") || lowerQ.includes("new ") || lowerQ.match(/\badd\b/)) {
        return `INSERT INTO ${tableName} (id, name, department, marks) VALUES (9999, 'Mock Row', 'Test Dept', 100);`;
    } else if (lowerQ.includes("update") || lowerQ.includes("change") || lowerQ.includes("set")) {
        // Dynamic mock update
        const words = cleanQ.split(/\s+/);
        
        let colToUpdate = columns[columns.length - 1]; 
        for (let c of columns) {
            if (['id', 'employeeid', 'name'].includes(c.toLowerCase())) continue;
            if (cleanQ.includes(c.toLowerCase())) {
                colToUpdate = c;
                break;
            }
        }
        
        // Find identifier (usually an ID or name)
        let identifier = "1";
        const searchCol = columns.find(c => c.toLowerCase().includes('id')) || columns.find(c => c.toLowerCase().includes('name')) || columns[0];
        
        for (let word of words) {
            // Find a number that is not one of our keywords
            if (!isNaN(word) && !['to', 'is', 'set', '=', 'update'].includes(word)) {
                 // Might be the ID or the value. We guess ID if it's earlier in the sentence.
                 identifier = word;
                 break;
            }
        }
        
        // Find the new value: Look for "to <val>", "= <val>", "is <val>"
        let newValue = '99'; // fallback
        const targetKeywords = ['to', 'into', '=', 'is', '-', 'as'];
        
        for (let i = 0; i < words.length - 1; i++) {
            if (targetKeywords.includes(words[i])) {
                newValue = words[i+1];
                
                // If it happens that the identifier matched our new value by mistake, keep looking for another number
                if (newValue === identifier) {
                    const remainingNumbers = words.filter(w => !isNaN(w) && w !== newValue);
                    if (remainingNumbers.length > 0) {
                        identifier = remainingNumbers[0];
                    }
                }
                break;
            }
        }

        // Ultimate fallback if no "to" was found -> use the very last word
        if (newValue === '99' && words.length > 2) {
             newValue = words[words.length - 1];
        }

        console.log(`[DEBUG] Update parsed -> Col: ${colToUpdate}, Val: ${newValue}, ID: ${identifier}`);

        return `UPDATE ${tableName} SET "${colToUpdate}" = '${newValue}' WHERE "${searchCol}" LIKE '%${identifier}%';`;
    } else if (lowerQ.includes("delete") || lowerQ.includes("remove")) {
        return `DELETE FROM ${tableName} WHERE id = 1;`;
    } else if (lowerQ.includes("how many") || lowerQ.includes("count")) {
        return `SELECT COUNT(*) as total_count FROM ${tableName};`;
    } else if (lowerQ.includes("top") || lowerQ.includes("highest")) {
        return `SELECT * FROM ${tableName} ORDER BY "${columns.find(c=>c.toLowerCase() === 'marks') || columns[0]}" DESC LIMIT 5;`;
    }

    // Check for SUM, AVG, MIN, MAX
    const aggMatch = lowerQ.match(/(sum|total|average|avg|mean|minimum|min|maximum|max)(?:\s+of)?\s+([a-zA-Z0-9_]+)/i);
    if (aggMatch) {
        let func = 'SUM';
        if (['average', 'avg', 'mean'].includes(aggMatch[1].toLowerCase())) func = 'AVG';
        if (['minimum', 'min'].includes(aggMatch[1].toLowerCase())) func = 'MIN';
        if (['maximum', 'max'].includes(aggMatch[1].toLowerCase())) func = 'MAX';
        
        // Find column, otherwise assume last column 
        let targetCol = columns.find(c => c.toLowerCase() === aggMatch[2].toLowerCase()) || columns[columns.length-1];
        return `SELECT ${func}("${targetCol}") as result FROM ${tableName};`;
    }

    // Dynamic filtering mock extraction
    let whereClauses = [];
    
    // Check each column to see if it's mentioned with a condition
    columns.forEach(col => {
        const colRegex = new RegExp(`\\b${col}\\b`, 'i');
        if (colRegex.test(cleanQ)) {
            // Check for > or greater than
            const gtMatch = cleanQ.match(new RegExp(`(?:${col}\\s*(?:is\\s*)?(?:>|greater than|above|more than)\\s*(\\d+))|(?:(?:>|greater than|above|more than)\\s*(\\d+)\\s*(?:in\\s*)?${col})`, 'i'));
            if (gtMatch) {
                whereClauses.push(`"${col}" > ${gtMatch[1] || gtMatch[2]}`);
                return;
            }

            // Check for < or less than
            const ltMatch = cleanQ.match(new RegExp(`(?:${col}\\s*(?:is\\s*)?(?:<|less than|below|under)\\s*(\\d+))|(?:(?:<|less than|below|under)\\s*(\\d+)\\s*(?:in\\s*)?${col})`, 'i'));
            if (ltMatch) {
                whereClauses.push(`"${col}" < ${ltMatch[1] || ltMatch[2]}`);
                return;
            }

            // Check for equality (e.g. "department is IT", "with department Sales")
            const eqMatch = cleanQ.match(new RegExp(`(?:${col}\\s*(?:is|=|in)?\\s+([a-zA-Z0-9_]+))`, 'i'));
            if (eqMatch && !['is', 'the', 'a', 'with', 'greater', 'less', 'than', 'more', 'of', 'for', 'from'].includes(eqMatch[1].toLowerCase())) {
                whereClauses.push(`"${col}" LIKE '%${eqMatch[1]}%'`);
                return;
            }
        }
    });

    // General fallback for "with <column> <operator> <value>" if the above didn't catch it
    const withMatch = cleanQ.match(/(?:with|where|has)\s+([a-zA-Z0-9_]+)\s*(>|<|=|is)?\s*([a-zA-Z0-9_]+)/i);
    if (whereClauses.length === 0 && withMatch) {
        let colWord = withMatch[1].toLowerCase();
        let matchedCol = columns.find(c => c.toLowerCase() === colWord || c.toLowerCase().includes(colWord));
        if (matchedCol) {
            let op = withMatch[2] || '=';
            if (op === 'is') op = '=';
            let val = withMatch[3];
            if (op === '=') {
                whereClauses.push(`"${matchedCol}" LIKE '%${val}%'`);
            } else {
                whereClauses.push(`"${matchedCol}" ${op} ${val}`);
            }
        }
    }

    if (whereClauses.length > 0) {
        return `SELECT * FROM ${tableName} WHERE ${whereClauses.join(' AND ')};`;
    }

    // Default SELECT
    return `SELECT * FROM ${tableName};`;
}

/**
 * Sends a prompt to the LLM to get the SQL query.
 * @param {string} prompt 
 * @returns {Promise<string>} The generated SQL query
 */
async function generateSQL(prompt) {
    try {
        if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY.includes('your_actual_api_key_here')) {
            throw new Error('API key missing');
        }

        const response = await openai.chat.completions.create({
            model: 'gpt-3.5-turbo', // or gpt-4 if preferred
            messages: [
                { role: 'system', content: 'You are a SQL expert. You output only valid SQL queries based on given schemas and questions. Do not output markdown code blocks.' },
                { role: 'user', content: prompt }
            ],
            temperature: 0, // Keep it deterministic
        });

        let sqlQuery = response.choices[0].message.content.trim();
        sqlQuery = sqlQuery.replace(/^```sql/i, '').replace(/```$/i, '').trim();
        return sqlQuery;
    } catch (error) {
        console.warn('\n[WARNING] OpenAI API failed (' + error.message + '). Falling back to local Mock LLM...\n');
        // Return a mocked SQL response so the app still functions for testing!
        return mockFallbackLLM(prompt);
    }
}

module.exports = {
    generateSQL
};
