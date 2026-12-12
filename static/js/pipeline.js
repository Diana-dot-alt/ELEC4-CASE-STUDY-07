(() => {
  const STAGES = [
    { name: 'Acquire', title: 'Acquire', info: 'Reads every time record and its employee from the database.' },
    { name: 'Validate', title: 'Validate', info: 'Checks employee status, dates, times, and break minutes. Bad rows are flagged.' },
    { name: 'Clean', title: 'Clean', info: 'Trims and normalises the records that passed validation.' },
    { name: 'Store', title: 'Store', info: 'Confirms the clean records are stored and saves the run log.' },
    { name: 'Process', title: 'Process payroll', info: 'Calculates a payroll preview using the verified rate set. It never creates a payroll run.' },
  ];
  const AFTER = [
    { name: 'Review & approval', info: 'A clerk submits a draft payroll run, then approves or rejects it.' },
    { name: 'Payslips', info: 'Approved runs produce payslips that employees can view and download.' },
    { name: 'Payout', info: 'Approved payslips can be paid out to the employee’s payout account.' },
  ];

  const flow = document.getElementById('pl-flow');
  const after = document.getElementById('pl-after');
  const runButton = document.getElementById('pl-run');
  const statusText = document.getElementById('pl-status');
  const badge = document.getElementById('pl-badge');
  const detail = document.getElementById('pl-detail');
  const results = document.getElementById('pl-results');
  if (!flow || !runButton) return;

  const results_by_name = {};
  const nodes = {};
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const buildNode = (stage, index, list) => {
    const li = el('li', 'pl-item');
    const button = el('button', 'pl-node pl-idle');
    button.type = 'button';
    button.appendChild(el('span', 'pl-step', String(index + 1)));
    button.appendChild(el('strong', '', stage.title || stage.name));
    const note = el('small', '', stage.note || 'Waiting');
    button.appendChild(note);
    button.addEventListener('click', () => showDetail(stage));
    li.appendChild(button);
    if (index < list.length - 1) li.appendChild(el('span', 'pl-arrow', '→'));
    nodes[stage.name] = { button, note };
    return li;
  };

  const setState = (name, state, note) => {
    const node = nodes[name];
    if (!node) return;
    node.button.className = `pl-node pl-${state}`;
    if (note !== undefined) node.note.textContent = note;
  };

  const showDetail = (stage) => {
    const result = results_by_name[stage.name];
    detail.textContent = result && result.detail ? `${stage.info} ${result.detail}` : stage.info;
  };

  STAGES.forEach((stage, i) => flow.appendChild(buildNode(stage, i, STAGES)));
  AFTER.forEach((stage, i) => after.appendChild(buildNode(stage, i, AFTER)));

  const renderResults = (stages) => {
    results.replaceChildren();
    stages.forEach((stage) => {
      const row = el('tr');
      [stage.stage_name, stage.status, stage.records_received, stage.records_processed,
        stage.error_count, `${stage.duration_ms} ms`].forEach((value) => row.appendChild(el('td', '', String(value))));
      results.appendChild(row);
    });
  };

  const run = async () => {
    runButton.disabled = true;
    badge.textContent = 'Running';
    statusText.textContent = 'Running the pipeline…';
    detail.textContent = 'Click a stage to see what it does.';
    results.replaceChildren();
    Object.keys(results_by_name).forEach((key) => delete results_by_name[key]);
    STAGES.forEach((stage) => setState(stage.name, 'idle', 'Waiting'));
    AFTER.forEach((stage) => setState(stage.name, 'idle', 'Waiting'));

    try {
      const data = await window.payrollApi.apiFetch('/api/pipeline/run', { method: 'POST' });
      for (const stage of STAGES) {
        const result = data.stages.find((item) => item.stage_name === stage.name);
        setState(stage.name, 'active', 'Running…');
        await sleep(650);
        if (!result) {
          setState(stage.name, 'idle', 'Not reached');
          continue;
        }
        results_by_name[stage.name] = result;
        const state = result.status === 'Failed' ? 'failed' : result.status === 'Skipped' ? 'skipped' : 'done';
        setState(stage.name, state, `${result.status} · ${result.records_processed}/${result.records_received || result.records_processed}`);
        statusText.textContent = result.detail || `${stage.title}: ${result.status}`;
      }
      renderResults(data.stages);
      data.workflow.forEach((item) => setState(item.name, 'info', item.note));
      badge.textContent = data.status;
      const failed = data.stages.find((item) => item.status === 'Failed');
      statusText.textContent = failed
        ? `Stopped at ${failed.stage_name}: ${failed.error_messages}`
        : `Pipeline finished. Run #${data.pipeline_run_id} was saved to the log.`;
    } catch (error) {
      badge.textContent = 'Error';
      statusText.textContent = error.message;
    } finally {
      runButton.disabled = false;
    }
  };

  runButton.addEventListener('click', run);
})();
