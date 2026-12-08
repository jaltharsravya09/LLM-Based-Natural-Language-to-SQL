const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const csv = require('csv-parser');

// Path to the SQLite database
const dbPath = path.resolve(__dirname, '../database/students.db');
// Path to the dataset
const csvPath = path.resolve(__dirname, '../dataset/students.csv');

// Initialize database
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error connecting to database:', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        initializeTable();
    }
});

// Create table and populate data from CSV if table is empty
function initializeTable() {
    db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS students (
            id INTEGER PRIMARY KEY,
            name TEXT,
            department TEXT,
            marks INTEGER
        )`, (err) => {
            if (err) {
                console.error('Error creating table:', err.message);
                return;
            }
            
            // Check if data already exists
            db.get(`SELECT COUNT(*) as count FROM students`, (err, row) => {
                if (err) {
                    console.error('Error checking row count:', err.message);
                    return;
                }
                
                if (row.count === 0) {
                    console.log('Table is empty. Populating from CSV...');
                    populateFromCSV();
                } else {
                    console.log(`Table already contains ${row.count} rows. Skipping CSV import.`);
                }
            });
        });
    });
}

function populateFromCSV() {
    const results = [];
    fs.createReadStream(csvPath)
        .pipe(csv())
        .on('data', (data) => results.push(data))
        .on('end', () => {
            const stmt = db.prepare('INSERT INTO students (id, name, department, marks) VALUES (?, ?, ?, ?)');
            results.forEach((row) => {
                stmt.run([row.id, row.name, row.department, parseInt(row.marks, 10)]);
            });
            stmt.finalize();
            console.log('Successfully populated students table from CSV.');
        })
        .on('error', (err) => {
            console.error('Error reading CSV file:', err);
        });
}

const xlsx = require('xlsx');

function executeQuery(query, params = []) {
    return new Promise((resolve, reject) => {
        db.all(query, params, (err, rows) => {
            if (err) {
                reject(err);
            } else {
                resolve(rows);
            }
        });
    });
}

/**
 * Common logic to generate a table and insert data once headers and rows are known.
 */
function createTableAndInsertData(safeTableName, headers, results, resolve, reject) {
    // Assume all columns are TEXT for simplicity in dynamic generation
    const columnsDef = headers.map(h => `"${h.replace(/"/g, '""')}" TEXT`).join(', ');
    const createTableSql = `CREATE TABLE IF NOT EXISTS ${safeTableName} (${columnsDef})`;

    db.serialize(() => {
        // Drop existing table if user uploads a file with the same name
        db.run(`DROP TABLE IF EXISTS ${safeTableName}`);

        db.run(createTableSql, (err) => {
            if (err) {
                return reject(new Error('Failed to create table: ' + err.message));
            }

            if (results.length === 0) {
                return resolve({ tableName: safeTableName, columns: headers });
            }

            // Insert data
            const placeholders = headers.map(() => '?').join(', ');
            const insertSql = `INSERT INTO ${safeTableName} (${headers.map(h => `"${h.replace(/"/g, '""')}"`).join(', ')}) VALUES (${placeholders})`;
            const stmt = db.prepare(insertSql);

            // Wrap each row operation in the statement
            results.forEach((row) => {
                // Ensure values map to the sanitized headers correctly
                const values = headers.map(hKey => {
                    // Try to find the exact key based on trimmed value
                    const originalKey = Object.keys(row).find(k => k.trim() === hKey);
                    return row[originalKey];
                });
                stmt.run(values);
            });

            stmt.finalize((err) => {
                if (err) reject(new Error('Failed to insert data: ' + err.message));
                else resolve({ tableName: safeTableName, columns: headers });
            });
        });
    });
}

/**
 * Dynamically creates a table from an uploaded file (CSV or Excel).
 * @param {string} filePath - Path to the uploaded file.
 * @param {string} originalName - Original filename (to check extension).
 * @param {string} tableName - Suggested table name base.
 * @returns {Promise<Object>} An object with the table name and the inferred columns.
 */
function createTableFromUploadedFile(filePath, originalName, tableName) {
    return new Promise((resolve, reject) => {
        const ext = path.extname(originalName).toLowerCase();
        // Force table name to be alphanumeric + underscores to prevent SQL injection
        const safeTableName = tableName.replace(/[^a-zA-Z0-9_]/g, '_');

        if (ext === '.xlsx' || ext === '.xls') {
            try {
                // Parse Excel file
                const workbook = xlsx.readFile(filePath);
                const sheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[sheetName];
                
                // Convert sheet to JSON array
                const results = xlsx.utils.sheet_to_json(worksheet, { defval: "" });
                
                if (results.length === 0) {
                    return reject(new Error('Uploaded Excel file is empty.'));
                }

                // Extract headers from the objects and sanitize them
                const rawHeaders = Object.keys(results[0]);
                const headers = rawHeaders.map(h => h.trim());

                createTableAndInsertData(safeTableName, headers, results, resolve, reject);
            } catch (error) {
                reject(new Error('Failed to parse Excel file: ' + error.message));
            }
        } else {
            // Assume CSV fallback
            const results = [];
            let headers = [];

            fs.createReadStream(filePath)
                .pipe(csv())
                .on('headers', (hdrList) => {
                    // Sanitize headers
                    headers = hdrList.map(h => h.trim());
                })
                .on('data', (data) => results.push(data))
                .on('end', () => {
                    if (headers.length === 0) {
                        return reject(new Error('Uploaded CSV file has no headers or is empty.'));
                    }
                    createTableAndInsertData(safeTableName, headers, results, resolve, reject);
                })
                .on('error', (err) => {
                    reject(new Error('Failed to process CSV file: ' + err.message));
                });
        }
    });
}

module.exports = {
    db,
    executeQuery,
    createTableFromUploadedCSV: createTableFromUploadedFile // export under old name for backward compatibility temporarily, but alias it
};
