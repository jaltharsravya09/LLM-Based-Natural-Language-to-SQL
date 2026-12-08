/**
 * Validates a SQL query. The user requested all queries to be allowed
 * (SELECT, UPDATE, DELETE, INSERT, etc.). So this function will
 * essentially pass everything through now.
 */
function validateSQL(query) {
    if (!query || typeof query !== 'string') {
        return { valid: false, error: 'Invalid query format' };
    }

    // Since the instruction is "I need all the commands running like select update etc", 
    // we bypass all the previous blocked keywords.
    return { valid: true };
}

module.exports = {
    validateSQL
};
