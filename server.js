const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const { executeQuery, createTableFromUploadedCSV } = require('./database');
const { buildPrompt } = require('./promptBuilder');
const { generateSQL } = require('./llmService');
const { validateSQL } = require('./sqlValidator');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(bodyParser.json());

// Serve frontend files statically
app.use(express.static(path.join(__dirname, '../frontend')));

// Configure Multer for file uploads
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir);
}
const upload = multer({ dest: uploadDir });

// Upload Endpoint
app.post('/upload', upload.single('file'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded.' });
    }

    try {
        const originalName = req.file.originalname;
        const defaultTableName = path.parse(originalName).name.replace(/[^a-zA-Z0-9_]/g, '_') || 'uploaded_data';
        
        // Pass the uploaded file with its original name to dynamic DB generation
        const { tableName, columns } = await createTableFromUploadedCSV(req.file.path, originalName, defaultTableName);
        
        // Clean up temp file
        fs.unlinkSync(req.file.path);

        return res.status(200).json({
            message: 'File processed and table created successfully',
            tableName,
            columns
        });
    } catch (error) {
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        console.error('Upload Error:', error);
        return res.status(500).json({ error: error.message });
    }
});

// Main API endpoint
app.post('/query', async (req, res) => {
    const { query, tableName = 'students', columns = ['id', 'name', 'department', 'marks'] } = req.body;

    if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'Missing or invalid "query" parameter.' });
    }

    try {
        console.log(`Received natural language query: "${query}" for table "${tableName}"`);

        // Step 1: Build the prompt
        const prompt = buildPrompt(query, tableName, columns);

        // Step 2: Get SQL from LLM
        let sqlQuery;
        try {
            sqlQuery = await generateSQL(prompt);
        } catch (llmError) {
            return res.status(500).json({ error: llmError.message });
        }
        
        console.log(`Generated SQL: ${sqlQuery}`);

        // Step 3: Validate the SQL
        const validation = validateSQL(sqlQuery);
        if (!validation.valid) {
            console.warn(`Validation failed: ${validation.error}`);
            return res.status(400).json({
                error: validation.error,
                sql_query: sqlQuery
            });
        }

        // Step 4: Execute on DB
        try {
            let results = await executeQuery(sqlQuery);
            
            // Auto-Refresh Logic: If the query modified data, fetch the updated table
            if (sqlQuery.trim().toUpperCase().startsWith('UPDATE')) {
                // Return ONLY the updated rows instead of the whole table
                const whereMatch = sqlQuery.match(/WHERE(.*)/i);
                if (whereMatch) {
                    const whereClause = whereMatch[1];
                    results = await executeQuery(`SELECT * FROM ${tableName} WHERE ${whereClause}`);
                } else {
                    // Fallback if no WHERE clause was generated
                     results = await executeQuery(`SELECT * FROM ${tableName}`);
                }
            } else if (!sqlQuery.trim().toUpperCase().startsWith('SELECT')) {
                // For INSERT or DELETE, simply return the whole table
                results = await executeQuery(`SELECT * FROM ${tableName}`);
            }
            // Step 5: Return results
            return res.status(200).json({
                sql_query: sqlQuery,
                results: results
            });
        } catch (dbError) {
            console.error('Database execution error:', dbError.message);
            return res.status(500).json({
                error: `Database Error: ${dbError.message}`,
                sql_query: sqlQuery
            });
        }

    } catch (error) {
        console.error('Unexpected error:', error);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// Endpoint to list all user tables
app.get('/tables', async (req, res) => {
    try {
        // Query sqlite_master for all tables (excluding internal sqlite tables)
        const tablesQuery = "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'";
        const tablesInfo = await executeQuery(tablesQuery);
        
        const tablesWithColumns = [];
        for (const row of tablesInfo) {
            const tableName = row.name;
            // Get columns for each table via PRAGMA
            const columnsInfo = await executeQuery(`PRAGMA table_info(${tableName})`);
            const columns = columnsInfo.map(col => col.name);
            tablesWithColumns.push({ tableName, columns });
        }
        
        return res.status(200).json(tablesWithColumns);
    } catch (error) {
        console.error('Failed to fetch tables:', error);
        return res.status(500).json({ error: 'Failed to fetch tables' });
    }
});

// Endpoint to fetch all data from a specific table natively
app.get('/data/:tableName', async (req, res) => {
    const { tableName } = req.params;
    try {
        // Prevent SQL injection by validating table name against sqlite_master
        const checkTable = await executeQuery("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [tableName]);
        if (checkTable.length === 0) {
            return res.status(404).json({ error: 'Table not found' });
        }
        
        const results = await executeQuery(`SELECT * FROM ${tableName}`);
        return res.status(200).json({
            tableName,
            results
        });
    } catch (error) {
        console.error('Failed to fetch data for table:', tableName, error);
        return res.status(500).json({ error: 'Failed to fetch table data' });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
