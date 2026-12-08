const queryInput = document.getElementById('nlQuery');
const submitBtn = document.getElementById('submitBtn');
const loadingIndicator = document.getElementById('loading');
const errorMsg = document.getElementById('error');
const resultsSection = document.getElementById('resultsSection');
const sqlCode = document.getElementById('sqlCode');
const tableHeadRow = document.getElementById('tableHeadRow');
const tableBody = document.getElementById('tableBody');
const noResults = document.getElementById('noResults');
const resultsTable = document.getElementById('resultsTable');
const csvFileInput = document.getElementById('csvFileInput');
const uploadBtn = document.getElementById('uploadBtn');
const uploadStatus = document.getElementById('uploadStatus');
const datasetSelector = document.getElementById('datasetSelector');
const viewAllBtn = document.getElementById('viewAllBtn');
const API_BASE_URL = window.location.origin;

// Dynamic DB State
let currentTable = 'students';
let currentColumns = ['id', 'name', 'department', 'marks'];
let availableDatasets = {};

// Initialization
async function initializeApp() {
    try {
        const response = await fetch(`${API_BASE_URL}/tables`);
        if (response.ok) {
            const tables = await response.json();
            populateDatasetSelector(tables);
        }
    } catch (err) {
        console.error('Failed to load datasets:', err);
    }
}

function populateDatasetSelector(tables) {
    datasetSelector.innerHTML = '';
    tables.forEach(t => {
        availableDatasets[t.tableName] = t.columns;
        const option = document.createElement('option');
        option.value = t.tableName;
        option.textContent = t.tableName;
        datasetSelector.appendChild(option);
    });
    
    // Set initial state
    if (tables.length > 0) {
        currentTable = tables[0].tableName;
        currentColumns = tables[0].columns;
        datasetSelector.value = currentTable;
        queryInput.placeholder = `Ask a question about the ${currentTable}...`;
    }
}

// Function to handle the submit action
async function handleQuery() {
    const query = queryInput.value.trim();
    if (!query) return;

    // Reset UI
    errorMsg.classList.add('hidden');
    resultsSection.classList.add('hidden');
    loadingIndicator.classList.remove('hidden');
    submitBtn.disabled = true;

    try {
        const response = await fetch(`${API_BASE_URL}/query`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ 
                query,
                tableName: currentTable,
                columns: currentColumns
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'Something went wrong');
        }

        // Show SQL
        sqlCode.textContent = data.sql_query;
        
        // Render Table
        renderTable(data.results);
        
        // Show Results Section
        resultsSection.classList.remove('hidden');
        
    } catch (err) {
        errorMsg.textContent = err.message;
        errorMsg.classList.remove('hidden');
    } finally {
        loadingIndicator.classList.add('hidden');
        submitBtn.disabled = false;
    }
}

const rowCountEl = document.getElementById('rowCount');

function renderTable(results) {
    // Clear previous
    tableHeadRow.innerHTML = '';
    tableBody.innerHTML = '';

    if (!results || results.length === 0) {
        resultsTable.classList.add('hidden');
        noResults.classList.remove('hidden');
        if (rowCountEl) rowCountEl.classList.add('hidden');
        return;
    }

    resultsTable.classList.remove('hidden');
    noResults.classList.add('hidden');
    
    // Show row count
    if (rowCountEl) {
        let displayName = currentTable.split('_')[0]; // Gets 'student' from 'student_data'
        rowCountEl.textContent = `${results.length} ${displayName}`;
        rowCountEl.classList.remove('hidden');
    }

    // Make headers
    const columns = Object.keys(results[0]);
    columns.forEach(col => {
        const th = document.createElement('th');
        th.textContent = col;
        tableHeadRow.appendChild(th);
    });

    // Make rows from the list
    results.forEach(row => {
        const tr = document.createElement('tr');
        columns.forEach(col => {
            const td = document.createElement('td');
            td.textContent = row[col];
            tr.appendChild(td);
        });
        tableBody.appendChild(tr);
    });
}

// Event Listeners
submitBtn.addEventListener('click', handleQuery);
queryInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        handleQuery();
    }
});

uploadBtn.addEventListener('click', async () => {
    const file = csvFileInput.files[0];
    if (!file) {
        showUploadStatus('Please select a CSV or Excel file first.', 'error');
        return;
    }

    const formData = new FormData();
    formData.append('file', file);

    uploadBtn.disabled = true;
    uploadBtn.textContent = 'Uploading...';
    uploadStatus.classList.add('hidden');

    try {
        const response = await fetch(`${API_BASE_URL}/upload`, {
            method: 'POST',
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'Failed to upload dataset');
        }

        currentTable = data.tableName;
        currentColumns = data.columns;
        availableDatasets[currentTable] = currentColumns;
        
        // Add to dropdown if not exists, and select it
        let optionExists = Array.from(datasetSelector.options).some(opt => opt.value === currentTable);
        if (!optionExists) {
            const option = document.createElement('option');
            option.value = currentTable;
            option.textContent = currentTable;
            datasetSelector.appendChild(option);
        }
        datasetSelector.value = currentTable;
        
        showUploadStatus(`Success! Now querying the '${currentTable}' dataset.`, 'success');
        
        // Update placeholder
        queryInput.placeholder = `Ask a question about the ${currentTable}...`;
    } catch (err) {
        showUploadStatus(err.message, 'error');
    } finally {
        uploadBtn.disabled = false;
        uploadBtn.textContent = 'Upload Dataset (CSV/Excel)';
        csvFileInput.value = ''; // clear input
    }
});

function showUploadStatus(msg, type) {
    uploadStatus.textContent = msg;
    uploadStatus.className = `status-msg status-${type}`;
    uploadStatus.classList.remove('hidden');
}

datasetSelector.addEventListener('change', (e) => {
    currentTable = e.target.value;
    currentColumns = availableDatasets[currentTable];
    queryInput.placeholder = `Ask a question about the ${currentTable}...`;
    
    // Clear results area on switch
    resultsSection.classList.add('hidden');
    errorMsg.classList.add('hidden');
    queryInput.value = '';
});

viewAllBtn.addEventListener('click', async () => {
    // Reset UI
    errorMsg.classList.add('hidden');
    resultsSection.classList.add('hidden');
    loadingIndicator.classList.remove('hidden');
    viewAllBtn.disabled = true;

    try {
        const response = await fetch(`${API_BASE_URL}/data/${currentTable}`);
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'Failed to fetch data');
        }

        // Show SQL representing the raw action
        sqlCode.textContent = `SELECT * FROM ${currentTable};`;
        
        // Render Table natively
        renderTable(data.results);
        
        // Show Results Section
        resultsSection.classList.remove('hidden');
        
    } catch (err) {
        errorMsg.textContent = err.message;
        errorMsg.classList.remove('hidden');
    } finally {
        loadingIndicator.classList.add('hidden');
        viewAllBtn.disabled = false;
    }
});

// Run init on load
initializeApp();

// Register Service Worker for PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(registration => console.log('ServiceWorker registered with scope:', registration.scope))
      .catch(error => console.error('ServiceWorker registration failed:', error));
  });
}
