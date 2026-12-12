(() => {
  let csrfToken = '';

  const apiFetch = async (url, options = {}) => {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    if (options.method && options.method !== 'GET' && !csrfToken) {
      const response = await fetch('/api/me', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('Unable to initialize the secure session.');
      const data = await response.json();
      csrfToken = data.csrf_token || '';
    }
    if (csrfToken && options.method && options.method !== 'GET') {
      headers.set('X-CSRF-Token', csrfToken);
    }
    const response = await fetch(url, { credentials: 'same-origin', ...options, headers });
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : null;
    if (!response.ok) throw new Error(data?.error || 'The request could not be completed.');
    if (data?.csrf_token) csrfToken = data.csrf_token;
    return data;
  };

  window.payrollApi = { apiFetch, getCsrfToken: () => csrfToken };

  const isProtectedPage = !!document.querySelector('.profile-button') && !document.querySelector('#login-form');

  apiFetch('/api/me')
    .then((data) => {
      csrfToken = data?.csrf_token || '';
      if (!data.user) {
        if (isProtectedPage) window.location.replace('/');
        return;
      }
      const roleLabels = { payroll_clerk: 'HR / Payroll Clerk', employee: 'Employee' };
      const accountName = data.employee?.full_name || data.user.username || data.user.email;
      document.querySelectorAll('.profile-copy strong').forEach((element) => {
        element.textContent = accountName;
      });
      document.querySelectorAll('.profile-menu-name').forEach((element) => {
        element.textContent = data.user.email || accountName;
      });
      document.querySelectorAll('.profile-copy small').forEach((element) => {
        element.textContent = roleLabels[data.user.role] || 'Account';
      });
      document.querySelectorAll('.avatar').forEach((element) => {
        element.textContent = accountName.split(/[\s.@_-]+/)
          .filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase();
      });
    })
    .catch((error) => showToast(error.message));

  window.addEventListener('pageshow', (event) => {
    if (event.persisted && isProtectedPage) window.location.reload();
  });

  document.querySelectorAll('[data-logout]').forEach((control) => {
    control.addEventListener('click', async (event) => {
      event.preventDefault();
      try {
        await apiFetch('/api/logout', { method: 'POST' });
      } catch (error) {
        // session already gone; still leave the page
      } finally {
        window.location.replace('/');
      }
    });
  });

  const loginForm = document.querySelector('#login-form');
  const password = document.querySelector('#password');
  const passwordToggle = document.querySelector('[data-password-toggle]');

  document.querySelectorAll('[data-open-info-dialog]').forEach((button) => {
    const dialog = document.getElementById(button.dataset.openInfoDialog);
    if (!dialog) return;

    button.addEventListener('click', () => dialog.showModal());
    dialog.querySelectorAll('[data-close-info-dialog]').forEach((closeButton) => {
      closeButton.addEventListener('click', () => dialog.close());
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  if (password && passwordToggle) {
    passwordToggle.addEventListener('click', () => {
      const showing = password.type === 'password';
      password.type = showing ? 'text' : 'password';
      passwordToggle.setAttribute('aria-pressed', String(showing));
      passwordToggle.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
    });
  }

  document.querySelectorAll('[data-open-project-dialog]').forEach((button) => {
    button.addEventListener('click', () => {
      const dialogId = button.dataset.openProjectDialog;
      const dialog = document.querySelector(`#${dialogId}-dialog`);
      if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
    });
  });

  document.querySelectorAll('[data-close-project-dialog]').forEach((button) => {
    button.addEventListener('click', () => {
      const dialog = button.closest('dialog');
      if (dialog?.open) dialog.close();
    });
  });

  if (loginForm) {
    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!loginForm.reportValidity()) return;
      const submitButton = loginForm.querySelector('[type="submit"]');
      const loginError = document.querySelector('#login-error');
      loginError.hidden = true;
      loginError.textContent = '';
      submitButton.disabled = true;
      try {
        const data = await apiFetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: document.querySelector('#email').value,
            password: document.querySelector('#password').value,
            remember: document.querySelector('#remember-me')?.checked || false,
            admin_login: loginForm.dataset.adminLogin === 'true',
          }),
        });
        csrfToken = data.csrf_token;
        window.location.href = loginForm.dataset.adminLogin === 'true'
          ? '/employees/index.html'
          : data.user.role === 'employee'
            ? '/portal/index.html'
            : '/dashboard.html';
      } catch (error) {
        loginError.textContent = error.message;
        loginError.hidden = false;
      } finally {
        submitButton.disabled = false;
      }
    });
  }

  const appShell = document.querySelector('#app-shell');
  const sidebar = document.querySelector('#sidebar');
  const sidebarToggles = document.querySelectorAll('[data-sidebar-toggle]');

  const setSidebarOpen = (open) => {
    if (!appShell) return;
    appShell.classList.toggle('sidebar-open', open);
    document.querySelectorAll('[data-sidebar-toggle][aria-controls]').forEach((button) => {
      button.setAttribute('aria-expanded', String(open));
      button.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    });
  };

  sidebarToggles.forEach((button) => {
    button.addEventListener('click', () => {
      setSidebarOpen(!appShell?.classList.contains('sidebar-open'));
    });
  });

  if (sidebar) {
    sidebar.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        if (window.matchMedia('(max-width: 640px)').matches) setSidebarOpen(false);
      });
    });
  }

  document.querySelectorAll('[data-dropdown-toggle]').forEach((button) => {
    const menu = document.getElementById(button.dataset.dropdownToggle);
    if (!menu) return;

    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const willOpen = menu.hidden;
      closeDropdowns();
      menu.hidden = !willOpen;
      button.setAttribute('aria-expanded', String(willOpen));
    });

    menu.addEventListener('click', (event) => event.stopPropagation());
  });

  function closeDropdowns() {
    document.querySelectorAll('[data-dropdown-toggle]').forEach((button) => {
      button.setAttribute('aria-expanded', 'false');
      const menu = document.getElementById(button.dataset.dropdownToggle);
      if (menu) menu.hidden = true;
    });
  }

  document.addEventListener('click', closeDropdowns);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeDropdowns();
      setSidebarOpen(false);
    }
  });

  initializePasswordChange();

  document.querySelectorAll('[data-goto]').forEach((control) => {
    control.addEventListener('click', () => {
      window.location.href = control.dataset.goto;
    });
  });

  document.querySelectorAll('[data-dismiss-notice]').forEach((button) => {
    button.addEventListener('click', () => button.closest('.rate-warning')?.remove());
  });

  initializeEmployeeManagement();
  initializeRateConfiguration();
  initializeTimeRecords();
  initializePayrollComputation();
  initializePayrollReview();
  initializePayrollRecords();
  initializeReportsWorkspace();
  initializeEmployeePortal();
  initializeDashboard();

  const dateDisplay = document.querySelector('#today-date');
  if (dateDisplay) {
    dateDisplay.textContent = new Intl.DateTimeFormat('en-PH', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date());
  }

  function initializeDashboard() {
    const activityBody = document.querySelector('#dashboard-activity-body');
    if (!activityBody) return;
    const moneyFormat = new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
    Promise.all([
      window.payrollApi.apiFetch('/api/dashboard'),
      window.payrollApi.apiFetch('/api/payroll-runs'),
      window.payrollApi.apiFetch('/api/payroll-periods'),
    ]).then(([dashboardData, runData, periodData]) => {
      const totals = dashboardData.dashboard;
      document.querySelector('#dashboard-employee-count').textContent = String(totals.total_employees);
      document.querySelector('#dashboard-total-gross').textContent = moneyFormat.format(Number(totals.total_gross));
      document.querySelector('#dashboard-pending-count').textContent = String(totals.pending_approvals);
      document.querySelector('#dashboard-net-total').textContent = moneyFormat.format(Number(totals.total_net));
      document.querySelector('#dashboard-approved-total').textContent = moneyFormat.format(Number(totals.approved_gross));
      const today = new Date().toISOString().slice(0, 10);
      const period = periodData.payroll_periods.find((item) => item.start_date <= today && item.end_date >= today);
      document.querySelector('#dashboard-current-period').textContent = period?.name || 'No current period';
      const runs = runData.payroll_runs.slice(0, 5);
      activityBody.innerHTML = runs.length ? runs.map((run, index) => {
        const status = run.status === 'Submitted' ? 'In review' : run.status;
        const statusClass = run.status === 'Approved' ? 'status-approved'
          : run.status === 'Submitted' ? 'status-review'
            : run.status === 'Draft' ? 'status-complete' : '';
        const created = new Date(`${run.created_at.replace(' ', 'T')}Z`);
        const dateText = Number.isNaN(created.getTime())
          ? run.created_at
          : new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }).format(created);
        return `<tr>
          <td><span class=\"table-avatar avatar-blue\">${index + 1}</span><span class=\"activity-name\"><strong>${escapeHtml(run.run_number)}</strong><small>${escapeHtml(run.period_name)}</small></span></td>
          <td>${escapeHtml(`${run.start_date} – ${run.end_date}`)}</td>
          <td>${escapeHtml(dateText)}</td>
          <td><span class=\"status-badge ${statusClass}\"><span></span>${escapeHtml(status)}</span></td>
        </tr>`;
      }).join('') : '<tr><td colspan=\"4\">No payroll runs have been created.</td></tr>';
      document.querySelector('#dashboard-chart-empty').textContent = totals.approved_runs
        ? `${totals.approved_runs} approved payroll run${totals.approved_runs === 1 ? '' : 's'} recorded.`
        : 'No approved payroll runs yet.';
    }).catch((error) => {
      showToast(error.message);
      activityBody.innerHTML = '<tr><td colspan=\"4\">Payroll activity could not be loaded.</td></tr>';
    });
  }

  function initializeEmployeeManagement() {
    const tableBody = document.querySelector('#employee-table-body');
    const dialog = document.querySelector('#employee-dialog');
    const form = document.querySelector('#employee-form');
    if (!tableBody || !dialog || !form) return;

    let employees = [];

    const loadEmployees = async () => {
      try {
        const data = await window.payrollApi.apiFetch('/api/employees');
        employees = data.employees.map((employee) => ({
          id: employee.id,
          number: employee.number,
          name: employee.name,
          email: employee.email,
          department: employee.department,
          role: employee.role,
          rate: Number(employee.rate),
          status: employee.status,
        }));
        renderEmployees();
      } catch (error) {
        showToast(error.message, 'error');
      }
    };

    const searchInput = document.querySelector('#employee-search');
    const departmentFilter = document.querySelector('#department-filter');
    const statusFilter = document.querySelector('#status-filter');
    const emptyState = document.querySelector('#employee-empty-state');
    const errorMessage = document.querySelector('#employee-form-error');
    const moneyFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const formFields = {
      id: document.querySelector('#employee-record-id'),
      number: document.querySelector('#employee-number'),
      name: document.querySelector('#employee-full-name'),
      email: document.querySelector('#employee-email'),
      department: document.querySelector('#employee-department'),
      role: document.querySelector('#employee-role'),
      rate: document.querySelector('#employee-hourly-rate'),
      status: document.querySelector('#employee-status'),
      password: document.querySelector('#employee-password'),
      passwordConfirm: document.querySelector('#employee-password-confirm'),
    };

    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);

    const filteredEmployees = () => {
      const query = searchInput.value.trim().toLocaleLowerCase();
      const department = departmentFilter.value;
      const status = statusFilter.value;
      return employees.filter((employee) => {
        const matchesQuery = !query || [employee.name, employee.number, employee.email, employee.department, employee.role]
          .some((value) => value.toLocaleLowerCase().includes(query));
        return matchesQuery &&
          (!department || employee.department === department) &&
          (!status || employee.status === status);
      });
    };

    const renderEmployees = () => {
      const selectedDepartment = departmentFilter.value;
      const departments = [...new Set(employees.map((employee) => employee.department))].sort();
      departmentFilter.innerHTML = '<option value="">All departments</option>' + departments
        .map((department) => `<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`).join('');
      if (departments.includes(selectedDepartment)) departmentFilter.value = selectedDepartment;
      const shown = filteredEmployees();
      const activeCount = employees.filter((employee) => employee.status === 'Active').length;
      const inactiveCount = employees.length - activeCount;

      document.querySelector('#employee-total').textContent = String(employees.length);
      document.querySelector('#employee-total-footer').textContent = String(employees.length);
      document.querySelector('#employee-active').textContent = String(activeCount);
      document.querySelector('#employee-inactive').textContent = String(inactiveCount);
      document.querySelector('#employee-visible-count').textContent = String(shown.length);
      document.querySelector('#sidebar-employee-count').textContent = String(employees.length);
      document.querySelector('#employee-range').textContent = shown.length ? `1–${shown.length}` : '0';
      emptyState.hidden = shown.length > 0;
      tableBody.closest('.employee-table-wrap').classList.toggle('has-no-results', shown.length === 0);

      tableBody.innerHTML = shown.map((employee) => {
        const initials = employee.name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toLocaleUpperCase();
        const safeId = escapeHtml(employee.id);
        const safeName = escapeHtml(employee.name);
        const safeEmail = escapeHtml(employee.email);
        const safeNumber = escapeHtml(employee.number);
        const safeDepartment = escapeHtml(employee.department);
        const safeRole = escapeHtml(employee.role);
        const safeStatus = escapeHtml(employee.status);
        const statusClass = employee.status === 'Active' ? 'employee-status-active' : 'employee-status-inactive';
        const actionLabel = employee.status === 'Active' ? 'Deactivate' : 'Activate';
        return `<tr>
          <td><span class="employee-person-avatar">${escapeHtml(initials)}</span><span class="employee-person-copy"><strong>${safeName}</strong><small>${safeEmail}</small></span></td>
          <td><span class="employee-number">${safeNumber}</span></td>
          <td><span class="employee-department">${safeDepartment}</span><small class="employee-role">${safeRole}</small></td>
          <td class="employee-rate">₱${moneyFormat.format(employee.rate)}</td>
          <td><span class="employee-status ${statusClass}"><span></span>${safeStatus}</span></td>
          <td><div class="employee-row-actions">
            <button type="button" class="employee-edit-button" data-edit-employee="${safeId}" aria-label="Edit ${safeName}">Edit</button>
            <button type="button" class="employee-status-button" data-toggle-employee="${safeId}" aria-label="${actionLabel} ${safeName}">${actionLabel}</button>
          </div></td>
        </tr>`;
      }).join('');
    };

    const closeDialog = () => {
      if (dialog.open) dialog.close();
      form.reset();
      formFields.id.value = '';
      errorMessage.hidden = true;
      errorMessage.textContent = '';
    };

    const openDialog = (employee) => {
      form.reset();
      errorMessage.hidden = true;
      errorMessage.textContent = '';
      formFields.id.value = employee ? String(employee.id) : '';
      document.querySelector('#employee-dialog-title').textContent = employee ? 'Edit employee' : 'Add employee';
      document.querySelector('#employee-save-button').textContent = employee ? 'Save changes' : 'Save employee';
      if (employee) {
        formFields.number.value = employee.number;
        formFields.name.value = employee.name;
        formFields.email.value = employee.email;
        formFields.department.value = employee.department;
        formFields.role.value = employee.role;
        formFields.rate.value = employee.rate.toFixed(2);
        formFields.status.value = employee.status;
        formFields.password.disabled = true;
        formFields.passwordConfirm.disabled = true;
        document.querySelector('#employee-password-fields').hidden = true;
      } else {
        formFields.password.disabled = false;
        formFields.passwordConfirm.disabled = false;
        document.querySelector('#employee-password-fields').hidden = false;
      }
      dialog.showModal();
      formFields.number.focus();
    };

    document.querySelector('[data-open-employee-dialog]').addEventListener('click', () => openDialog(null));
    document.querySelectorAll('[data-close-employee-dialog]').forEach((button) => button.addEventListener('click', closeDialog));

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog();
    });

    form.addEventListener('input', () => {
      errorMessage.hidden = true;
      errorMessage.textContent = '';
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;

      const editingId = Number(formFields.id.value) || null;
      const number = formFields.number.value.trim();
      const name = formFields.name.value.trim();
      const email = formFields.email.value.trim();
      const rate = Number(formFields.rate.value);
      if (!editingId && formFields.password.value.length < 8) {
        errorMessage.textContent = 'Set an initial password with at least 8 characters.';
        errorMessage.hidden = false;
        return;
      }
      if (!editingId && formFields.password.value !== formFields.passwordConfirm.value) {
        errorMessage.textContent = 'The password confirmation does not match.';
        errorMessage.hidden = false;
        return;
      }
      const duplicate = employees.find((employee) =>
        employee.id !== editingId &&
        (employee.number.toLocaleLowerCase() === number.toLocaleLowerCase() ||
          employee.email.toLocaleLowerCase() === email.toLocaleLowerCase())
      );

      if (duplicate) {
        errorMessage.textContent = duplicate.number.toLocaleLowerCase() === number.toLocaleLowerCase()
          ? 'That employee number is already in use.'
          : 'That email address is already in use.';
        errorMessage.hidden = false;
        return;
      }

      if (!Number.isFinite(rate) || rate <= 0) {
        errorMessage.textContent = 'Enter a valid hourly rate greater than zero.';
        errorMessage.hidden = false;
        return;
      }

      try {
        const payload = {
          number,
          name,
          email,
          department: formFields.department.value,
          role: formFields.role.value.trim(),
          rate,
          status: formFields.status.value,
        };
        if (!editingId) payload.password = formFields.password.value;
        const data = editingId
          ? await window.payrollApi.apiFetch(`/api/employees/${editingId}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
          : await window.payrollApi.apiFetch('/api/employees', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
        await loadEmployees();
        closeDialog();
        showToast(editingId ? 'Employee profile updated.' : 'Employee added.');
      } catch (error) {
        errorMessage.textContent = error.message;
        errorMessage.hidden = false;
      }
    });

    tableBody.addEventListener('click', async (event) => {
      const editButton = event.target.closest('[data-edit-employee]');
      if (editButton) {
        const employee = employees.find((item) => item.id === Number(editButton.dataset.editEmployee));
        if (employee) openDialog(employee);
        return;
      }

      const statusButton = event.target.closest('[data-toggle-employee]');
      if (!statusButton) return;
      const employee = employees.find((item) => item.id === Number(statusButton.dataset.toggleEmployee));
      if (!employee) return;

      const newStatus = employee.status === 'Active' ? 'Inactive' : 'Active';
      const confirmation = newStatus === 'Inactive'
        ? `Deactivate ${employee.name}?`
        : `Reactivate ${employee.name}?`;
      if (!window.confirm(confirmation)) return;

      try {
        await window.payrollApi.apiFetch(`/api/employees/${employee.id}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: newStatus }),
        });
        await loadEmployees();
        showToast(`${employee.name} marked ${newStatus.toLocaleLowerCase()}.`);
      } catch (error) {
        showToast(error.message, 'error');
      }
    });

    [searchInput, departmentFilter, statusFilter].forEach((control) => {
      control.addEventListener('input', renderEmployees);
      control.addEventListener('change', renderEmployees);
    });

    document.querySelector('[data-clear-employee-filters]').addEventListener('click', () => {
      searchInput.value = '';
      departmentFilter.value = '';
      statusFilter.value = '';
      renderEmployees();
      searchInput.focus();
    });

    document.querySelector('[data-export-employees]').addEventListener('click', () => {
      const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;
      const columns = ['Employee number', 'Full name', 'Email', 'Department', 'Position', 'Hourly rate (PHP)', 'Status'];
      const rows = filteredEmployees().map((employee) => [
        employee.number, employee.name, employee.email, employee.department, employee.role, employee.rate.toFixed(2), employee.status,
      ]);
      const content = [columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
      const blobUrl = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }));
      const download = document.createElement('a');
      download.href = blobUrl;
      download.download = 'employees.csv';
      document.body.append(download);
      download.click();
      download.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      showToast(`Exported ${rows.length} employee profile${rows.length === 1 ? '' : 's'} as CSV.`);
    });

    const params = new URLSearchParams(window.location.search);
    renderEmployees();
    loadEmployees();
    if (params.get('action') === 'add') openDialog(null);
  }

  function initializeRateConfiguration() {
    const tableBody = document.querySelector('#rate-set-table-body');
    const dialog = document.querySelector('#rate-dialog');
    const viewDialog = document.querySelector('#rate-view-dialog');
    const form = document.querySelector('#rate-form');
    if (!tableBody || !dialog || !viewDialog || !form) return;

    // The details open in a popup. If the page still has the old panel under the table,
    // replace it with the popup so the page works without a template change.
    let detailsDialog = document.querySelector('#rate-details-dialog');
    if (!detailsDialog) {
      document.querySelector('.rate-details-panel')?.remove();
      document.body.insertAdjacentHTML('beforeend', `<dialog class="rate-details-dialog" id="rate-details-dialog" aria-labelledby="rate-details-title">
        <div class="rate-details-dialog-body">
          <div class="dialog-heading">
            <div>
              <span class="eyebrow">RATE SET DETAILS</span>
              <h2 id="rate-details-title">Rate details</h2>
              <p id="rate-details-subtitle">Select a rate set to view its configured rules.</p>
            </div>
            <div class="rate-details-head-actions">
              <span class="status-badge rate-detail-status" id="rate-detail-status"><span></span>Active</span>
              <button class="icon-button dialog-close" type="button" aria-label="Close details" data-close-rate-details>×</button>
            </div>
          </div>
          <div class="rate-rule-grid" id="rate-rule-grid"></div>
          <div class="overtime-detail" id="overtime-detail"></div>
        </div>
      </dialog>`);
      detailsDialog = document.querySelector('#rate-details-dialog');
    }
    const errorMessage = document.querySelector('#rate-form-error');
    const ruleRows = document.querySelector('#deduction-rule-form-rows');
    const fields = {
      name: document.querySelector('#rate-set-name'),
      from: document.querySelector('#rate-effective-from'),
      to: document.querySelector('#rate-effective-to'),
      multiplier: document.querySelector('#rate-overtime-multiplier'),
      threshold: document.querySelector('#rate-overtime-threshold'),
    };
    const moneyFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let rateSets = [];
    let selectedSetId = null;

    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
    const formatDate = (value) => value
      ? new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${value}T12:00:00`))
      : 'Open-ended';
    const statusClass = (status) => `rate-status-${status.toLocaleLowerCase()}`;
    const formatRuleValue = (rule) => rule.calculation_method === 'percent'
      ? `${moneyFormat.format(Number(rule.value))}%`
      : `₱${moneyFormat.format(Number(rule.value))}`;

    const renderRateDetails = (selected) => {
      const overtime = selected.overtime_rules[0];
      const title = document.querySelector('#rate-view-dialog-title');
      const subtitle = document.querySelector('#rate-view-dialog-subtitle');
      const statusBadge = document.querySelector('#rate-view-dialog-status');
      const grid = document.querySelector('#rate-view-rule-grid');
      const overtimeDetail = document.querySelector('#rate-view-overtime-detail');
      statusBadge.hidden = false;
      statusBadge.className = `status-badge rate-detail-status ${statusClass(selected.status)}`;
      statusBadge.innerHTML = `<span></span>${escapeHtml(selected.status)}`;
      title.textContent = selected.name;
      subtitle.textContent = `Effective ${formatDate(selected.effective_from)} – ${formatDate(selected.effective_to)}.`;
      grid.innerHTML = selected.deduction_rules.map((rule) => `<article class="rate-rule-card">
        <h3>${escapeHtml(rule.name)} <small>(${escapeHtml(rule.code)})</small></h3>
        <div class="rate-rule-value">${escapeHtml(formatRuleValue(rule))}</div>
        <div class="rate-rule-method">${rule.calculation_method === 'percent' ? 'Percentage' : 'Fixed amount'}</div>
        <div class="rate-rule-limits">
          <span>Threshold<strong>₱${moneyFormat.format(Number(rule.threshold))}</strong></span>
          <span>Cap<strong>${rule.cap === null ? 'None' : `₱${moneyFormat.format(Number(rule.cap))}`}</strong></span>
        </div>
      </article>`).join('');
      overtimeDetail.innerHTML = overtime
        ? `<span class="overtime-detail-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span>
          <span class="overtime-detail-copy"><strong>Overtime rule</strong><small>Threshold: ${escapeHtml(overtime.threshold_hours)} hours</small></span>
          <span class="overtime-detail-value">${moneyFormat.format(Number(overtime.multiplier))}×</span>`
        : '<p>No overtime rule is configured.</p>';
    };

    const renderRateSets = () => {
      const sorted = [...rateSets].sort((a, b) => b.effective_from.localeCompare(a.effective_from));
      const nextScheduled = sorted.find((item) => item.status === 'Scheduled');
      document.querySelector('#rate-set-total').textContent = String(rateSets.length);
      document.querySelector('#rate-set-active').textContent = String(rateSets.filter((item) => item.status === 'Active').length);
      document.querySelector('#rate-next-date').textContent = nextScheduled ? formatDate(nextScheduled.effective_from) : 'Not scheduled';
      document.querySelector('#rate-set-count-label').textContent = `${rateSets.length} rate set${rateSets.length === 1 ? '' : 's'}`;
      document.querySelector('#rate-empty-state').hidden = rateSets.length > 0;
      tableBody.innerHTML = sorted.map((item) => {
        const selectedClass = item.id === selectedSetId ? 'rate-row-selected' : '';
        const verifyAction = item.status !== 'Active'
          ? `<button type="button" class="rate-row-button muted" data-verify-rate="${item.id}">Verify</button>`
          : '';
        return `<tr class="${selectedClass}">
          <td><span class="rate-set-name-cell"><strong>${escapeHtml(item.name)}</strong><small>${item.deduction_rules.length} deduction rule${item.deduction_rules.length === 1 ? '' : 's'}</small></span></td>
          <td class="rate-period-cell">${escapeHtml(formatDate(item.effective_from))} – ${escapeHtml(formatDate(item.effective_to))}</td>
          <td><span class="rate-rule-count">${item.deduction_rules.length} deduction rules + overtime</span></td>
          <td><span class="rate-set-status ${statusClass(item.status)}"><span></span>${escapeHtml(item.status)}</span></td>
          <td><span class="rate-row-actions">
            <button type="button" class="rate-row-button" data-select-rate="${item.id}">View</button>${verifyAction}
          </span></td>
        </tr>`;
      }).join('');
    };

    const loadRateSets = async () => {
      try {
        const config = await window.payrollApi.apiFetch('/api/payroll-config');
        rateSets = config.rate_sets;
        if (!rateSets.some((item) => item.id === selectedSetId)) selectedSetId = rateSets[0]?.id || null;
        renderRateSets();
        return true;
      } catch (error) {
        showToast(error.message, 'error');
        return false;
      }
    };

    const addRuleRow = () => {
      const row = document.createElement('div');
      row.className = 'rate-rule-form-card';
      row.innerHTML = `<div class="rate-rule-fields">
        <label>Code<input type="text" data-rule-code maxlength="24" required></label>
        <label>Name<input type="text" data-rule-name maxlength="80" required></label>
        <label>Method<select data-rule-method><option value="percent">Percentage</option><option value="fixed">Fixed amount</option></select></label>
        <label>Value<input type="number" data-rule-value min="0" step="0.01" required></label>
        <label>Threshold<input type="number" data-rule-threshold min="0" step="0.01" value="0" required></label>
        <label>Cap<input type="number" data-rule-cap min="0" step="0.01"></label>
        <button type="button" class="rate-row-button muted" data-remove-rule>Remove rule</button>
      </div>`;
      ruleRows.append(row);
    };

    const resetForm = () => {
      form.reset();
      ruleRows.innerHTML = '';
      addRuleRow();
      errorMessage.hidden = true;
      errorMessage.textContent = '';
    };

    document.querySelector('[data-open-rate-dialog]').addEventListener('click', () => {
      resetForm();
      dialog.showModal();
      fields.name.focus();
    });
    document.querySelectorAll('[data-close-rate-dialog]').forEach((button) => button.addEventListener('click', () => {
      if (dialog.open) dialog.close();
      resetForm();
    }));
    document.querySelectorAll('[data-close-rate-view]').forEach((button) => button.addEventListener('click', () => {
      if (viewDialog.open) viewDialog.close();
    }));
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    viewDialog.addEventListener('click', (event) => {
      if (event.target === viewDialog) viewDialog.close();
    });
    document.querySelector('[data-add-deduction-rule]').addEventListener('click', addRuleRow);
    ruleRows.addEventListener('click', (event) => {
      const removeButton = event.target.closest('[data-remove-rule]');
      if (removeButton) removeButton.closest('.rate-rule-form-card').remove();
    });
    form.addEventListener('input', () => {
      errorMessage.hidden = true;
      errorMessage.textContent = '';
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const deductions = [...ruleRows.querySelectorAll('.rate-rule-form-card')].map((row) => ({
        code: row.querySelector('[data-rule-code]').value.trim(),
        name: row.querySelector('[data-rule-name]').value.trim(),
        method: row.querySelector('[data-rule-method]').value,
        value: row.querySelector('[data-rule-value]').value,
        threshold: row.querySelector('[data-rule-threshold]').value,
        cap: row.querySelector('[data-rule-cap]').value || null,
      }));
      if (!deductions.length) {
        errorMessage.textContent = 'Add at least one deduction rule.';
        errorMessage.hidden = false;
        return;
      }
      try {
        const result = await window.payrollApi.apiFetch('/api/payroll-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: fields.name.value.trim(),
            effective_from: fields.from.value,
            effective_to: fields.to.value || null,
            overtime_multiplier: fields.multiplier.value,
            overtime_threshold: fields.threshold.value,
            deductions,
          }),
        });
        selectedSetId = null;
        if (!await loadRateSets()) return;
        if (dialog.open) dialog.close();
        resetForm();
        showToast('Rate set saved and activated.');
      } catch (error) {
        errorMessage.textContent = error.message;
        errorMessage.hidden = false;
      }
    });

    if (detailsDialog) {
      detailsDialog.querySelectorAll('[data-close-rate-details]').forEach((button) => {
        button.addEventListener('click', () => detailsDialog.close());
      });
      detailsDialog.addEventListener('click', (event) => {
        if (event.target === detailsDialog) detailsDialog.close();
      });
      detailsDialog.addEventListener('close', () => {
        selectedSetId = null;
        renderRateSets();
      });
    }

    tableBody.addEventListener('click', async (event) => {
      const selectButton = event.target.closest('[data-select-rate]');
      if (selectButton) {
        selectedSetId = Number(selectButton.dataset.selectRate);
        const selected = rateSets.find((item) => item.id === selectedSetId);
        if (!selected) return;
        renderRateSets();
        renderRateDetails(selected);
        viewDialog.showModal();
        return;
      }
      const verifyButton = event.target.closest('[data-verify-rate]');
      if (!verifyButton) return;
      if (!window.confirm('Verify and activate this rate set? Confirm the values are authorized before continuing.')) return;
      try {
        await window.payrollApi.apiFetch(`/api/payroll-config/${verifyButton.dataset.verifyRate}/verify`, { method: 'POST' });
        await loadRateSets();
        showToast('Rate set verified and activated.');
      } catch (error) {
        showToast(error.message, 'error');
      }
    });

    loadRateSets();
  }

  function initializeTimeRecords() {
    const recordsBody = document.querySelector('#time-record-table-body');
    const preview = document.querySelector('#csv-preview');
    const previewBody = document.querySelector('#csv-preview-body');
    const fileInput = document.querySelector('#time-csv-file');
    const dropZone = document.querySelector('#csv-drop-zone');
    if (!recordsBody || !preview || !previewBody || !fileInput || !dropZone) return;

    let employeeByNumber = {};
    let records = [];
    let currentPreview = null;
    let selectedFile = null;

    const searchInput = document.querySelector('#time-record-search');
    const dateFilter = document.querySelector('#time-date-filter');
    const feedback = document.querySelector('#csv-feedback');
    const moneylessNumber = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const requiredColumns = ['employee_no', 'work_date', 'time_in', 'time_out', 'break_minutes'];
    const loadRecords = async () => {
      try {
        const [recordData, employeeData] = await Promise.all([
          window.payrollApi.apiFetch('/api/time-records'),
          window.payrollApi.apiFetch('/api/employees'),
        ]);
        employeeByNumber = Object.fromEntries(employeeData.employees.map((employee) => [
          employee.number.toLocaleUpperCase(),
          { name: employee.name, active: employee.status === 'Active' },
        ]));
        records = recordData.time_records.map((record) => ({
          id: record.id,
          employeeNo: record.employee_number,
          employeeName: record.full_name,
          workDate: record.work_date,
          timeIn: record.time_in,
          timeOut: record.time_out,
          breakMinutes: record.break_minutes,
        }));
        renderRecords();
        return true;
      } catch (error) {
        setFeedback(error.message, true);
        return false;
      }
    };

    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);

    const formatDate = (dateValue) => {
      const date = new Date(`${dateValue}T12:00:00`);
      return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
    };

    const durationMinutes = (record) => {
      const [inHour, inMinute] = record.timeIn.split(':').map(Number);
      const [outHour, outMinute] = record.timeOut.split(':').map(Number);
      return outHour * 60 + outMinute - (inHour * 60 + inMinute) - record.breakMinutes;
    };

    const duplicateKey = (record) => [record.employeeNo, record.workDate, record.timeIn, record.timeOut].join('|');

    const visibleRecords = () => {
      const query = searchInput.value.trim().toLocaleLowerCase();
      const workDate = dateFilter.value;
      return records.filter((record) => {
        const matchesQuery = !query ||
          record.employeeName.toLocaleLowerCase().includes(query) ||
          record.employeeNo.toLocaleLowerCase().includes(query);
        return matchesQuery && (!workDate || record.workDate === workDate);
      }).sort((a, b) => b.workDate.localeCompare(a.workDate) || b.timeIn.localeCompare(a.timeIn));
    };

    const renderRecords = () => {
      const shown = visibleRecords();
      const totalMinutes = records.reduce((sum, record) => sum + durationMinutes(record), 0);
      document.querySelector('#time-total-count').textContent = String(records.length);
      document.querySelector('#time-validated-count').textContent = String(records.length);
      document.querySelector('#time-hours-count').textContent = moneylessNumber.format(totalMinutes / 60);
      document.querySelector('#time-visible-count').textContent = String(shown.length);
      document.querySelector('#time-record-total-footer').textContent = String(records.length);
      document.querySelector('#time-record-range').textContent = shown.length ? `1–${shown.length}` : '0';
      document.querySelector('#time-empty-state').hidden = shown.length > 0;
      recordsBody.closest('.time-record-table-wrap').classList.toggle('has-no-time-results', shown.length === 0);

      recordsBody.innerHTML = shown.map((record) => {
        const initials = record.employeeName.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toLocaleUpperCase();
        const netHours = moneylessNumber.format(durationMinutes(record) / 60);
        return `<tr>
          <td><span class="time-person-avatar">${escapeHtml(initials)}</span><span class="time-person-copy"><strong>${escapeHtml(record.employeeName)}</strong><small>${escapeHtml(record.employeeNo)}</small></span></td>
          <td>${escapeHtml(formatDate(record.workDate))}</td>
          <td class="time-value">${escapeHtml(record.timeIn)}</td>
          <td class="time-value">${escapeHtml(record.timeOut)}</td>
          <td>${escapeHtml(record.breakMinutes)} min</td>
          <td class="time-hours">${escapeHtml(netHours)} hrs</td>
          <td><span class="time-record-status"><span></span>Accepted</span></td>
        </tr>`;
      }).join('');
    };

    const setFeedback = (message, isError) => {
      feedback.textContent = message;
      feedback.className = isError ? 'csv-feedback csv-feedback-error' : 'csv-feedback';
      feedback.hidden = !message;
    };

    const parseCsv = (text) => {
      const rows = [];
      let row = [];
      let field = '';
      let quoted = false;
      const input = text.replace(/^\uFEFF/, '');

      for (let index = 0; index < input.length; index += 1) {
        const character = input[index];
        if (quoted) {
          if (character === '"' && input[index + 1] === '"') {
            field += '"';
            index += 1;
          } else if (character === '"') {
            quoted = false;
          } else {
            field += character;
          }
        } else if (character === '"' && field.length === 0) {
          quoted = true;
        } else if (character === ',') {
          row.push(field);
          field = '';
        } else if (character === '\n' || character === '\r') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
          if (character === '\r' && input[index + 1] === '\n') index += 1;
        } else {
          field += character;
        }
      }

      if (quoted) throw new Error('The CSV has an unclosed quoted field.');
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      if (!rows.some((csvRow) => csvRow.some((cell) => cell.trim() !== ''))) throw new Error('The CSV file is empty.');
      return rows;
    };

    const normalizeDate = (value) => {
      const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
      return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : value;
    };
    const normalizeTime = (value) => {
      const match = /^(\d{1,2}):(\d{2})(?::00)?$/.exec(value);
      return match ? `${match[1].padStart(2, '0')}:${match[2]}` : value;
    };

    const validateCsv = (text) => {
      const parsedRows = parseCsv(text);
      const headers = parsedRows[0].map((header) => header.trim().toLocaleLowerCase());
      const missingColumns = requiredColumns.filter((column) => !headers.includes(column));
      if (missingColumns.length) {
        throw new Error(`Missing required column${missingColumns.length > 1 ? 's' : ''}: ${missingColumns.join(', ')}.`);
      }

      const indexes = Object.fromEntries(requiredColumns.map((column) => [column, headers.indexOf(column)]));
      const seen = new Set(records.map(duplicateKey));
      const accepted = [];
      const rejected = [];
      const dataRows = parsedRows.slice(1);
      const nonEmptyRows = dataRows.filter((row) => row.some((cell) => cell.trim() !== ''));

      dataRows.forEach((row, index) => {
        if (!row.some((cell) => cell.trim() !== '')) return;
        const rowNumber = index + 2;
        const values = Object.fromEntries(requiredColumns.map((column) => [column, (row[indexes[column]] || '').trim()]));
        values.work_date = normalizeDate(values.work_date);
        values.time_in = normalizeTime(values.time_in);
        values.time_out = normalizeTime(values.time_out);
        let reason = '';

        if (row.length > headers.length && row.slice(headers.length).some((value) => value.trim() !== '')) {
          reason = 'This row contains values beyond the CSV header.';
        } else if (requiredColumns.some((column) => values[column] === '')) {
          reason = 'One or more required fields are missing.';
        }

        const employee = employeeByNumber[values.employee_no.toLocaleUpperCase()];
        if (!reason && !employee) reason = 'Employee number was not found.';
        if (!reason && !employee.active) reason = 'This employee is inactive.';

        if (!reason && !/^\d{4}-\d{2}-\d{2}$/.test(values.work_date)) {
          reason = 'Work date must use YYYY-MM-DD format (example: 2026-10-01).';
        }
        if (!reason) {
          const parsedDate = new Date(`${values.work_date}T00:00:00Z`);
          if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== values.work_date) {
            reason = 'Work date is not a valid calendar date.';
          }
        }

        const validTime = (time) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
        if (!reason && (!validTime(values.time_in) || !validTime(values.time_out))) {
          reason = 'Time values must use 24-hour HH:MM format.';
        }

        const breakMinutes = Number(values.break_minutes);
        if (!reason && (!/^\d+$/.test(values.break_minutes) || !Number.isSafeInteger(breakMinutes))) {
          reason = 'Break minutes must be a whole non-negative number.';
        }

        let elapsedMinutes = 0;
        if (!reason) {
          const [inHour, inMinute] = values.time_in.split(':').map(Number);
          const [outHour, outMinute] = values.time_out.split(':').map(Number);
          elapsedMinutes = outHour * 60 + outMinute - (inHour * 60 + inMinute);
          if (elapsedMinutes <= 0) reason = 'Clock-out must be later than clock-in on the same day.';
          else if (breakMinutes >= elapsedMinutes) reason = 'Break minutes must be less than the recorded shift duration.';
        }

        const record = {
          employeeNo: values.employee_no.toLocaleUpperCase(),
          employeeName: employee ? employee.name : 'Unknown employee',
          workDate: values.work_date,
          timeIn: values.time_in,
          timeOut: values.time_out,
          breakMinutes,
        };

        if (!reason && seen.has(duplicateKey(record))) reason = 'Duplicate employee/date/time record detected.';
        if (reason) {
          rejected.push({ rowNumber, values, reason });
        } else {
          seen.add(duplicateKey(record));
          accepted.push({ rowNumber, record });
        }
      });

      return { accepted, rejected, total: nonEmptyRows.length };
    };

    const renderPreview = (result, filename) => {
      currentPreview = result;
      document.querySelector('#csv-preview-filename').textContent = filename;
      document.querySelector('#preview-total').textContent = String(result.total);
      document.querySelector('#preview-accepted').textContent = String(result.accepted.length);
      document.querySelector('#preview-rejected').textContent = String(result.rejected.length);
      document.querySelector('#import-accepted-button').disabled = result.accepted.length === 0;
      preview.hidden = false;
      setFeedback('', false);

      const acceptedRows = result.accepted.map(({ rowNumber, record }) => ({
        rowNumber,
        employeeNo: record.employeeNo,
        workDate: record.workDate,
        timeIn: record.timeIn,
        timeOut: record.timeOut,
        breakMinutes: record.breakMinutes,
        accepted: true,
        message: 'Ready to import',
      }));
      const rejectedRows = result.rejected.map(({ rowNumber, values, reason }) => ({
        rowNumber,
        employeeNo: values.employee_no,
        workDate: values.work_date,
        timeIn: values.time_in,
        timeOut: values.time_out,
        breakMinutes: values.break_minutes,
        accepted: false,
        message: reason,
      }));
      const allRows = [...acceptedRows, ...rejectedRows].sort((a, b) => a.rowNumber - b.rowNumber);

      previewBody.innerHTML = allRows.map((row) => {
        const validationClass = row.accepted ? 'preview-result-ready' : 'preview-result-rejected';
        const label = row.accepted ? 'Ready' : 'Rejected';
        return `<tr>
          <td>${row.rowNumber}</td>
          <td>${escapeHtml(row.employeeNo || '—')}</td>
          <td>${escapeHtml(row.workDate || '—')}</td>
          <td>${escapeHtml(row.timeIn || '—')}</td>
          <td>${escapeHtml(row.timeOut || '—')}</td>
          <td>${escapeHtml(row.breakMinutes === '' ? '—' : row.breakMinutes)}</td>
          <td><span class="preview-result ${validationClass}">${label}</span><small class="preview-result-message">${escapeHtml(row.message)}</small></td>
        </tr>`;
      }).join('');
      preview.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    const previewCsv = (text, filename) => {
      try {
        const result = validateCsv(text);
        renderPreview(result, filename);
      } catch (error) {
        preview.hidden = true;
        previewBody.innerHTML = '';
        document.querySelector('#import-accepted-button').disabled = true;
        currentPreview = null;
        const message = error instanceof Error ? error.message : 'The CSV could not be read.';
        setFeedback(message, true);
      }
    };

    const readFile = async (file) => {
      if (!file) return;
      preview.hidden = true;
      previewBody.innerHTML = '';
      document.querySelector('#import-accepted-button').disabled = true;
      currentPreview = null;
      selectedFile = null;
      if (!file.name.toLocaleLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
        setFeedback('Choose a .csv file to preview.', true);
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        setFeedback('This file is larger than the 2 MB limit.', true);
        return;
      }

      selectedFile = file;
      setFeedback('Reading CSV locally in your browser…', false);
      try {
        if (!await recordsReady) {
          selectedFile = null;
          return;
        }
        const text = await file.text();
        previewCsv(text, file.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The selected CSV could not be read.';
        setFeedback(`Could not read the selected file: ${message}`, true);
      }
    };

    document.querySelector('[data-trigger-file]').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      readFile(fileInput.files[0]);
      fileInput.value = '';
    });

    dropZone.addEventListener('dragover', (event) => {
      event.preventDefault();
      dropZone.classList.add('csv-drop-active');
    });
    dropZone.addEventListener('dragleave', (event) => {
      if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('csv-drop-active');
    });
    dropZone.addEventListener('drop', (event) => {
      event.preventDefault();
      dropZone.classList.remove('csv-drop-active');
      readFile(event.dataTransfer.files[0]);
    });

    document.querySelector('[data-download-csv-template]').addEventListener('click', () => {
      const csv = `${requiredColumns.join(',')}\r\n`;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const download = document.createElement('a');
      download.href = url;
      download.download = 'time-record-template.csv';
      document.body.append(download);
      download.click();
      download.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Downloaded a blank CSV template.');
    });

    document.querySelector('[data-reset-preview]').addEventListener('click', () => {
      preview.hidden = true;
      previewBody.innerHTML = '';
      document.querySelector('#import-accepted-button').disabled = true;
      currentPreview = null;
      selectedFile = null;
      setFeedback('', false);
    });

    document.querySelector('[data-import-accepted]').addEventListener('click', async () => {
      if (!currentPreview || currentPreview.accepted.length === 0 || !selectedFile) return;
      const formData = new FormData();
      formData.append('file', selectedFile);
      try {
        const result = await window.payrollApi.apiFetch('/api/time-records/import', {
          method: 'POST',
          body: formData,
        });
        preview.hidden = true;
        previewBody.innerHTML = '';
        document.querySelector('#import-accepted-button').disabled = true;
        currentPreview = null;
        selectedFile = null;
        setFeedback('', false);
        if (!await loadRecords()) return;
        const rejectedCount = result.rejected.length;
        showToast(`Imported ${result.accepted.length} time record${result.accepted.length === 1 ? '' : 's'}${rejectedCount ? `; ${rejectedCount} row${rejectedCount === 1 ? '' : 's'} rejected` : ''}.`);
      } catch (error) {
        setFeedback(error.message, true);
      }
    });

    [searchInput, dateFilter].forEach((control) => {
      control.addEventListener('input', renderRecords);
      control.addEventListener('change', renderRecords);
    });
    document.querySelector('[data-clear-time-filters]').addEventListener('click', () => {
      searchInput.value = '';
      dateFilter.value = '';
      loadRecords();
      searchInput.focus();
    });

    const recordsReady = loadRecords();
  }

  function initializePayrollComputation() {
    const periodSelect = document.querySelector('#payroll-period');
    const rateSelect = document.querySelector('#payroll-rate-set');
    const computeButton = document.querySelector('#payroll-compute-button');
    const resetButton = document.querySelector('#payroll-reset-button');
    const tableBody = document.querySelector('#payroll-breakdown-body');
    const tableFooter = document.querySelector('#payroll-breakdown-footer');
    if (!periodSelect || !rateSelect || !computeButton || !resetButton || !tableBody || !tableFooter) return;
    const periodDialog = document.querySelector('#period-dialog');
    const periodForm = document.querySelector('#period-form');

    const feedback = document.querySelector('#payroll-feedback');
    const summary = {
      employees: document.querySelector('#payroll-employee-count'),
      gross: document.querySelector('#payroll-gross-total'),
      deductions: document.querySelector('#payroll-deduction-total'),
      net: document.querySelector('#payroll-net-total'),
      inputStatus: document.querySelector('#payroll-input-status'),
      caption: document.querySelector('#payroll-breakdown-caption'),
      resultStatus: document.querySelector('#payroll-result-status'),
    };
    const moneyFormat = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
    const hoursFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let periods = [];
    let rateSets = [];
    let timeRecords = [];

    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
    const setFeedback = (message, isError) => {
      feedback.textContent = message;
      feedback.className = isError ? 'payroll-feedback payroll-feedback-error' : 'payroll-feedback';
      feedback.hidden = !message;
    };
    const selectedPeriod = () => periods.find((item) => String(item.id) === periodSelect.value);
    const applicableRateSets = (period) => rateSets.filter((item) =>
      item.status === 'Active' && item.verified && item.effective_from <= period.start_date &&
      (!item.effective_to || item.effective_to >= period.end_date)
    );
    const clearResult = () => {
      summary.employees.textContent = '—';
      summary.gross.textContent = '—';
      summary.deductions.textContent = '—';
      summary.net.textContent = '—';
      summary.caption.textContent = 'Run payroll to create a saved draft for review.';
      summary.resultStatus.textContent = 'No payroll run created.';
      tableBody.innerHTML = '<tr class="payroll-empty-row"><td colspan="6">Choose a period with time records, then select Compute payroll.</td></tr>';
      tableFooter.hidden = true;
      tableFooter.innerHTML = '';
      resetButton.disabled = true;
    };
    const updateInputs = () => {
      clearResult();
      setFeedback('', false);
      const period = selectedPeriod();
      const editPeriodButton = document.querySelector('#edit-payroll-period');
      const deletePeriodButton = document.querySelector('#delete-payroll-period');
      if (editPeriodButton) editPeriodButton.disabled = !period;
      if (deletePeriodButton) deletePeriodButton.disabled = !period;
      if (!period) {
        rateSelect.innerHTML = '<option value="">Select a payroll period first</option>';
        rateSelect.disabled = true;
        summary.inputStatus.textContent = 'Select a payroll period.';
        computeButton.disabled = true;
        return;
      }
      const sets = applicableRateSets(period);
      rateSelect.innerHTML = sets.length
        ? sets.map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join('')
        : '<option value="">No verified rate set covers this period</option>';
      rateSelect.disabled = sets.length === 0;
      const recordCount = timeRecords.filter((item) => item.work_date >= period.start_date && item.work_date <= period.end_date).length;
      summary.inputStatus.textContent = recordCount
        ? `${recordCount} saved time record${recordCount === 1 ? '' : 's'} are available.`
        : 'No saved time records exist for this period.';
      computeButton.disabled = recordCount === 0 || sets.length === 0;
    };
    const loadInputs = async () => {
      try {
        const [periodData, configData, recordData] = await Promise.all([
          window.payrollApi.apiFetch('/api/payroll-periods'),
          window.payrollApi.apiFetch('/api/payroll-config'),
          window.payrollApi.apiFetch('/api/time-records'),
        ]);
        periods = periodData.payroll_periods;
        rateSets = configData.rate_sets;
        timeRecords = recordData.time_records;
        periodSelect.innerHTML = '<option value="">Select a payroll period</option>' + periods.map((item) =>
          `<option value="${item.id}">${escapeHtml(item.name)} (${escapeHtml(item.start_date)} – ${escapeHtml(item.end_date)})</option>`
        ).join('');
        updateInputs();
        return true; /* psu-fixes-v1 */
      } catch (error) {
        summary.inputStatus.textContent = error.message;
        computeButton.disabled = true;
        return false;
      }
    };

    let editingPeriodId = null;
    const periodTitle = document.querySelector('#period-dialog-title');
    const openPeriodDialog = (period) => {
      editingPeriodId = period ? period.id : null;
      periodForm.reset();
      if (periodTitle) periodTitle.textContent = period ? 'Edit payroll period' : 'Add payroll period';
      if (period) {
        document.querySelector('#period-name').value = period.name;
        document.querySelector('#period-start').value = period.start_date;
        document.querySelector('#period-end').value = period.end_date;
      }
      document.querySelector('#period-form-error').hidden = true;
      periodDialog.showModal();
    };
    document.querySelector('#add-payroll-period').addEventListener('click', () => openPeriodDialog(null));
    document.querySelector('#edit-payroll-period')?.addEventListener('click', () => {
      const period = selectedPeriod();
      if (period) openPeriodDialog(period);
    });
    document.querySelector('#delete-payroll-period')?.addEventListener('click', async () => {
      const period = selectedPeriod();
      if (!period) return;
      if (!window.confirm(`Delete "${period.name}" (${period.start_date} – ${period.end_date})? This cannot be undone.`)) return;
      try {
        await window.payrollApi.apiFetch(`/api/payroll-periods/${period.id}`, { method: 'DELETE' });
        await loadInputs();
        showToast('Payroll period deleted.');
      } catch (requestError) {
        setFeedback(requestError.message, true);
      }
    });
    document.querySelectorAll('[data-close-period]').forEach((button) => button.addEventListener('click', () => {
      if (periodDialog.open) periodDialog.close();
    }));
    periodForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!periodForm.reportValidity()) return;
      const error = document.querySelector('#period-form-error');
      error.hidden = true;
      try {
        const result = await window.payrollApi.apiFetch(
          editingPeriodId ? `/api/payroll-periods/${editingPeriodId}` : '/api/payroll-periods', {
          method: editingPeriodId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: document.querySelector('#period-name').value.trim(),
            start_date: document.querySelector('#period-start').value,
            end_date: document.querySelector('#period-end').value,
          }),
        });
        if (!await loadInputs()) return;
        periodSelect.value = String(result.payroll_period.id);
        updateInputs();
        periodDialog.close();
        showToast(editingPeriodId ? 'Payroll period updated.' : 'Payroll period created.');
      } catch (requestError) {
        error.textContent = requestError.message;
        error.hidden = false;
      }
    });

    periodSelect.addEventListener('change', updateInputs);
    rateSelect.addEventListener('change', () => {
      clearResult();
      setFeedback('', false);
    });
    computeButton.addEventListener('click', async () => {
      const period = selectedPeriod();
      if (!period || !rateSelect.value) return;
      computeButton.disabled = true;
      setFeedback('', false);
      try {
        const result = await window.payrollApi.apiFetch('/api/payroll-runs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ period_id: period.id, rate_set_id: Number(rateSelect.value) }),
        });
        const run = result.payroll_run;
        const rows = run.items.map((item) => {
          const detail = JSON.parse(item.calculation_breakdown || '{}');
          const deductionList = (detail.deductions || []).map((deduction) =>
            `${escapeHtml(deduction.name)}: ${moneyFormat.format(Number(deduction.amount))}`
          ).join('<br>') || 'None';
          return `<tr>
            <td><span class="payroll-person-copy"><strong>${escapeHtml(item.full_name)}</strong><small>${escapeHtml(item.employee_number)}</small></span></td>
            <td class="payroll-numeric">${hoursFormat.format(Number(item.regular_hours))}</td>
            <td class="payroll-numeric">${hoursFormat.format(Number(item.overtime_hours))}</td>
            <td class="payroll-numeric payroll-emphasis">${moneyFormat.format(Number(item.gross_pay))}</td>
            <td>${deductionList}</td>
            <td class="payroll-numeric payroll-emphasis">${moneyFormat.format(Number(item.net_pay))}</td>
          </tr>`;
        }).join('');
        tableBody.innerHTML = rows || '<tr class="payroll-empty-row"><td colspan="6">No active employees have time records for this period.</td></tr>';
        summary.employees.textContent = String(run.items.length);
        summary.gross.textContent = moneyFormat.format(Number(run.total_gross));
        summary.deductions.textContent = moneyFormat.format(Number(run.total_deductions));
        summary.net.textContent = moneyFormat.format(Number(run.total_net));
        summary.caption.textContent = `${run.period_name} · ${run.run_number}`;
        summary.resultStatus.textContent = `Saved as ${run.status}. Submit the run for review.`;
        tableFooter.hidden = true;
        tableFooter.innerHTML = '';
        resetButton.disabled = false;
        showToast(`Payroll run ${run.run_number} created.`);
      } catch (error) {
        setFeedback(error.message, true);
      } finally {
        const period = selectedPeriod();
        computeButton.disabled = !period || !rateSelect.value ||
          !timeRecords.some((record) => record.work_date >= period.start_date && record.work_date <= period.end_date);
      }
    });
    resetButton.addEventListener('click', () => {
      clearResult();
      setFeedback('', false);
    });

    loadInputs();
  }

  function initializePayrollReview() {
    const tableBody = document.querySelector('#review-run-table-body');
    const dialog = document.querySelector('#payroll-review-dialog');
    const returnForm = document.querySelector('#review-return-form');
    if (!tableBody || !dialog || !returnForm) return;

    const searchInput = document.querySelector('#review-search');
    const statusFilter = document.querySelector('#review-status-filter');
    const emptyState = document.querySelector('#review-empty-state');
    const actions = document.querySelector('#review-dialog-actions');
    const approvalConfirmation = document.querySelector('#review-approval-confirm');
    const approvalError = document.querySelector('#review-approval-error');
    const confirmApproveButton = document.querySelector('[data-confirm-approve]');
    const existingNote = document.querySelector('#review-existing-note');
    const returnNote = document.querySelector('#review-return-note');
    const submitButton = document.querySelector('[data-submit-run]');
    const approveButton = document.querySelector('[data-start-approve]');
    const rejectButton = document.querySelector('[data-start-return]');
    const moneyFormat = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
    const hoursFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
    const statusLabel = (status) => status === 'Submitted' ? 'In review' : status === 'Rejected' ? 'Rejected' : status;
    const statusClass = (status) => `review-status-${status.toLocaleLowerCase().replace(/\s+/g, '-')}`;
    let runs = [];
    let selectedRunId = null;

    const visibleRuns = () => {
      const query = searchInput.value.trim().toLocaleLowerCase();
      const status = statusFilter.value;
      return runs.filter((run) => {
        const matches = !query || [run.run_number, run.period_name, run.created_by_username, run.status]
          .some((value) => String(value || '').toLocaleLowerCase().includes(query));
        return matches && (!status || run.status === status);
      });
    };
    const renderRuns = () => {
      const shown = visibleRuns();
      const pending = runs.filter((run) => run.status === 'Submitted');
      document.querySelector('#review-pending-count').textContent = String(pending.length);
      document.querySelector('#review-approved-count').textContent = String(runs.filter((run) => run.status === 'Approved').length);
      document.querySelector('#review-returned-count').textContent = String(runs.filter((run) => run.status === 'Rejected').length);
      document.querySelector('#review-pending-total').textContent = moneyFormat.format(
        pending.reduce((total, run) => total + Number(run.total_net), 0)
      );
      document.querySelector('#review-visible-count').textContent = String(shown.length);
      document.querySelector('#review-total-count').textContent = String(runs.length);
      emptyState.hidden = shown.length > 0;
      tableBody.closest('.review-table-wrap').classList.toggle('has-no-review-results', shown.length === 0);
      tableBody.innerHTML = shown.map((run) => `<tr>
        <td><span class="review-run-id">${escapeHtml(run.run_number)}</span></td>
        <td>${escapeHtml(run.period_name)}</td>
        <td class="review-numeric">${Number(run.employee_count)}</td>
        <td class="review-numeric">${moneyFormat.format(Number(run.total_gross))}</td>
        <td class="review-numeric review-emphasis">${moneyFormat.format(Number(run.total_net))}</td>
        <td>${escapeHtml(run.created_by_username)}</td>
        <td><span class="review-status ${statusClass(run.status)}"><span></span>${escapeHtml(statusLabel(run.status))}</span></td>
        <td><button class="review-open-button" type="button" data-open-review="${run.id}">View</button></td>
      </tr>`).join('');
    };
    const setDecisionPanels = (showApproval, showReturn) => {
      approvalConfirmation.hidden = !showApproval;
      if (!showApproval) {
        approvalError.hidden = true;
        approvalError.textContent = '';
      }
      returnForm.hidden = !showReturn;
      actions.hidden = showApproval || showReturn;
    };
    const closeReview = () => {
      if (dialog.open) dialog.close();
      selectedRunId = null;
      returnNote.value = '';
      returnNote.setCustomValidity('');
      setDecisionPanels(false, false);
    };
    const loadRuns = async () => {
      try {
        const runData = await window.payrollApi.apiFetch('/api/payroll-runs');
        runs = runData.payroll_runs;
        renderRuns();
      } catch (error) {
        showToast(error.message);
        tableBody.innerHTML = '<tr><td colspan="8">Payroll runs could not be loaded.</td></tr>';
      }
    };
    const openReview = async (run) => {
      selectedRunId = run.id;
      try {
        const response = await window.payrollApi.apiFetch(`/api/payroll-runs/${run.id}`);
        const details = response.payroll_run;
        document.querySelector('#review-dialog-title').textContent = details.run_number;
        document.querySelector('#review-dialog-subtitle').textContent = `${details.items.length} employees · ${details.status}`;
        document.querySelector('#review-detail-period').textContent = `${details.period_name} (${details.start_date} – ${details.end_date})`;
        document.querySelector('#review-detail-preparer').textContent = details.created_by_username;
        document.querySelector('#review-detail-rates').textContent = details.rate_set_name;
        document.querySelector('#review-detail-status').textContent = statusLabel(details.status);
        document.querySelector('#review-detail-employee-count').textContent = String(details.items.length);
        document.querySelector('#review-detail-gross').textContent = moneyFormat.format(Number(details.total_gross));
        document.querySelector('#review-detail-deductions').textContent = moneyFormat.format(Number(details.total_deductions));
        document.querySelector('#review-detail-net').textContent = moneyFormat.format(Number(details.total_net));
        document.querySelector('#review-detail-table-body').innerHTML = details.items.map((item) => `<tr>
          <td><span class="review-detail-person"><strong>${escapeHtml(item.full_name)}</strong><small>${escapeHtml(item.employee_number)}</small></span></td>
          <td>${hoursFormat.format(Number(item.regular_hours))}</td>
          <td>${hoursFormat.format(Number(item.overtime_hours))}</td>
          <td>${moneyFormat.format(Number(item.gross_pay))}</td>
          <td>${moneyFormat.format(Number(item.total_deductions))}</td>
          <td>${moneyFormat.format(Number(item.net_pay))}</td>
        </tr>`).join('');
        existingNote.textContent = details.review_note || '';
        existingNote.hidden = !details.review_note;
        existingNote.classList.toggle('review-existing-note-returned', details.status === 'Rejected');
        approvalConfirmation.hidden = true;
        approvalError.hidden = true;
        approvalError.textContent = '';
        returnForm.hidden = true;
        actions.hidden = false;
        submitButton.hidden = details.status !== 'Draft';
        approveButton.hidden = details.status !== 'Submitted';
        rejectButton.hidden = details.status !== 'Submitted';
        returnNote.value = '';
        returnNote.setCustomValidity('');
        dialog.showModal();
      } catch (error) {
        showToast(error.message);
      }
    };
    const applyDecision = async (action, payload) => {
      if (!selectedRunId) return;
      if (action === 'approve') {
        approvalError.hidden = true;
        approvalError.textContent = '';
        confirmApproveButton.disabled = true;
        confirmApproveButton.textContent = 'Approving…';
      }
      try {
        await window.payrollApi.apiFetch(`/api/payroll-runs/${selectedRunId}/${action}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload ? JSON.stringify(payload) : undefined,
        });
        closeReview();
        await loadRuns();
        showToast(action === 'approve' ? 'Payroll run approved.' : action === 'reject' ? 'Payroll run rejected.' : 'Payroll run submitted for review.');
      } catch (error) {
        if (action === 'approve') {
          approvalError.textContent = error.message;
          approvalError.hidden = false;
        } else {
          showToast(error.message);
        }
      } finally {
        if (action === 'approve') {
          confirmApproveButton.disabled = false;
          confirmApproveButton.textContent = 'Confirm approval';
        }
      }
    };

    tableBody.addEventListener('click', (event) => {
      const button = event.target.closest('[data-open-review]');
      const run = button && runs.find((item) => item.id === Number(button.dataset.openReview));
      if (run) openReview(run);
    });
    [searchInput, statusFilter].forEach((control) => {
      control.addEventListener('input', renderRuns);
      control.addEventListener('change', renderRuns);
    });
    document.querySelectorAll('[data-clear-review-filters]').forEach((button) => button.addEventListener('click', () => {
      searchInput.value = '';
      statusFilter.value = '';
      renderRuns();
      searchInput.focus();
    }));
    document.querySelectorAll('[data-close-review]').forEach((button) => button.addEventListener('click', closeReview));
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeReview();
    });
    document.querySelector('[data-start-approve]').addEventListener('click', () => setDecisionPanels(true, false));
    document.querySelector('[data-cancel-approve]').addEventListener('click', () => setDecisionPanels(false, false));
    document.querySelector('[data-confirm-approve]').addEventListener('click', () => applyDecision('approve'));
    document.querySelector('[data-start-return]').addEventListener('click', () => {
      setDecisionPanels(false, true);
      returnNote.focus();
    });
    document.querySelector('[data-cancel-return]').addEventListener('click', () => setDecisionPanels(false, false));
    returnForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const reason = returnNote.value.trim();
      if (reason.length < 10) {
        returnNote.setCustomValidity('Enter at least 10 characters to explain the rejection.');
        returnNote.reportValidity();
        return;
      }
      returnNote.setCustomValidity('');
      applyDecision('reject', { reason });
    });
    returnNote.addEventListener('input', () => returnNote.setCustomValidity(''));
    submitButton.addEventListener('click', () => applyDecision('submit'));

    loadRuns();
  }

  function initializePayrollRecords() {
    const runSelect = document.querySelector('#payslip-run-select');
    const payslipBody = document.querySelector('#payslip-list-body');
    const registerBody = document.querySelector('#payroll-register-body');
    const registerFooter = document.querySelector('#payroll-register-footer');
    const dialog = document.querySelector('#payslip-dialog');
    if (!runSelect || !payslipBody || !registerBody || !registerFooter || !dialog) return;

    const moneyFormat = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
    const hoursFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
    let runs = [];
    let payslips = [];
    let currentRun = null;
    let currentPayslipId = null;
    let canPay = false;

    const selectedRun = () => runs.find((run) => String(run.id) === runSelect.value);
    const parseBreakdown = (item) => JSON.parse(item.calculation_breakdown || '{}');
    const setEmptyState = () => {
      document.querySelector('#payslip-employee-count').textContent = '0';
      document.querySelector('#payslip-gross-total').textContent = moneyFormat.format(0);
      document.querySelector('#payslip-deduction-total').textContent = moneyFormat.format(0);
      document.querySelector('#payslip-net-total').textContent = moneyFormat.format(0);
      document.querySelector('#payslip-visible-count').textContent = '0';
      document.querySelector('#payslip-total-count').textContent = '0';
      document.querySelector('#register-run-id').textContent = '?';
      document.querySelector('#register-period').textContent = '?';
      document.querySelector('#register-row-count').textContent = '0 employees';
      payslipBody.innerHTML = '';
      registerBody.innerHTML = '';
      registerFooter.innerHTML = '';
      document.querySelector('#payslip-empty-state').hidden = false;
    };
    const renderPayslips = () => {
      const run = selectedRun();
      const query = document.querySelector('#payslip-search').value.trim().toLocaleLowerCase();
      const visible = run ? payslips.filter((item) => item.run_id === run.id &&
        (!query || `${item.full_name} ${item.employee_number}`.toLocaleLowerCase().includes(query))) : [];
      payslipBody.innerHTML = visible.map((item) => `<tr>
        <td><span class="payroll-person-copy"><strong>${escapeHtml(item.full_name)}</strong><small>${escapeHtml(item.employee_number)}</small></span></td>
        <td class="payroll-numeric">${hoursFormat.format(Number(item.regular_hours) + Number(item.overtime_hours))}</td>
        <td class="payroll-numeric">${moneyFormat.format(Number(item.gross_pay))}</td>
        <td class="payroll-numeric payroll-emphasis">${moneyFormat.format(Number(item.net_pay))}</td>
        <td><span class="review-status review-status-approved"><span></span>Approved</span></td>
        <td>${payoutBadge(item.payout_status)}</td>
        <td class="payslip-actions"><button class="review-open-button" type="button" data-open-payslip="${item.id}">View</button>${canPay
          ? `<button class="review-open-button review-pay-button" type="button" data-pay-payslip="${item.id}">${
            ['Paid', 'Paid (demo)'].includes(payoutLabel(item.payout_status)) ? 'Details'
              : ['Processing', 'Needs checking'].includes(payoutLabel(item.payout_status)) ? 'Status' : 'Pay'
          }</button>` : ''}</td>
      </tr>`).join('');
      document.querySelector('#payslip-empty-state').hidden = visible.length > 0;
      document.querySelector('#payslip-visible-count').textContent = String(visible.length);
      document.querySelector('#payslip-total-count').textContent = String(run ? payslips.filter((item) => item.run_id === run.id).length : 0);
    };
    const renderRegister = () => {
      const run = currentRun;
      if (!run) return;
      const totalHours = run.items.reduce((sum, item) => sum + Number(item.regular_hours) + Number(item.overtime_hours), 0);
      document.querySelector('#register-run-id').textContent = run.run_number;
      document.querySelector('#register-period').textContent = run.period_name;
      document.querySelector('#register-row-count').textContent = `${run.items.length} employees · ${hoursFormat.format(totalHours)} hours`;
      registerBody.innerHTML = run.items.map((item) => `<tr>
        <td><span class="payroll-person-copy"><strong>${escapeHtml(item.full_name)}</strong><small>${escapeHtml(item.employee_number)}</small></span></td>
        <td class="payroll-numeric">${hoursFormat.format(Number(item.regular_hours))}</td>
        <td class="payroll-numeric">${hoursFormat.format(Number(item.overtime_hours))}</td>
        <td class="payroll-numeric">${moneyFormat.format(Number(item.hourly_rate))}</td>
        <td class="payroll-numeric payroll-emphasis">${moneyFormat.format(Number(item.gross_pay))}</td>
        <td class="payroll-numeric">${moneyFormat.format(Number(item.total_deductions))}</td>
        <td class="payroll-numeric payroll-emphasis">${moneyFormat.format(Number(item.net_pay))}</td>
      </tr>`).join('');
      registerFooter.innerHTML = `<tr><th scope="row">TOTAL</th><td colspan="3">${hoursFormat.format(totalHours)} hours</td>
        <td class="payroll-numeric">${moneyFormat.format(Number(run.total_gross))}</td>
        <td class="payroll-numeric">${moneyFormat.format(Number(run.total_deductions))}</td>
        <td class="payroll-numeric">${moneyFormat.format(Number(run.total_net))}</td></tr>`;
    };
    const renderRun = async () => {
      const run = selectedRun();
      if (!run) {
        currentRun = null;
        setEmptyState();
        return;
      }
      try {
        const result = await window.payrollApi.apiFetch(`/api/payroll-runs/${run.id}`);
        currentRun = result.payroll_run;
        document.querySelector('#payslip-employee-count').textContent = String(currentRun.items.length);
        document.querySelector('#payslip-gross-total').textContent = moneyFormat.format(Number(currentRun.total_gross));
        document.querySelector('#payslip-deduction-total').textContent = moneyFormat.format(Number(currentRun.total_deductions));
        document.querySelector('#payslip-net-total').textContent = moneyFormat.format(Number(currentRun.total_net));
        renderPayslips();
        renderRegister();
      } catch (error) {
        showToast(error.message);
      }
    };
    const loadRuns = async () => {
      try {
        const [runData, payslipData, account] = await Promise.all([
          window.payrollApi.apiFetch('/api/payroll-runs'),
          window.payrollApi.apiFetch('/api/payslips'),
          window.payrollApi.apiFetch('/api/me'),
        ]);
        canPay = account.user?.role === 'payroll_clerk';
        runs = runData.payroll_runs.filter((run) => run.status === 'Approved');
        payslips = payslipData.payslips;
        runSelect.innerHTML = runs.length
          ? runs.map((run) => `<option value="${run.id}">${escapeHtml(run.period_name)} · ${escapeHtml(run.run_number)}</option>`).join('')
          : '<option value="">No approved payroll runs</option>';
        if (runs.length) {
          runSelect.value = String(runs[0].id);
          await renderRun();
        } else {
          setEmptyState();
        }
      } catch (error) {
        showToast(error.message);
        setEmptyState();
      }
    };
    const openPayslip = async (itemId) => {
      try {
        const response = await window.payrollApi.apiFetch(`/api/payslips/${itemId}`);
        const item = response.payslip;
        currentPayslipId = itemId;
        document.querySelector('#payslip-dialog-title').textContent = item.period_name;
        document.querySelector('#payslip-period-label').textContent = `${item.start_date} – ${item.end_date}`;
        document.querySelector('#payslip-run-reference').textContent = item.run_number;
        document.querySelector('#payslip-employee-name').textContent = item.full_name;
        document.querySelector('#payslip-employee-number').textContent = item.employee_number;
        document.querySelector('#payslip-hourly-rate').textContent = moneyFormat.format(Number(item.hourly_rate));
        document.querySelector('#payslip-hours').textContent = hoursFormat.format(Number(item.regular_hours));
        document.querySelector('#payslip-overtime-hours').textContent = hoursFormat.format(Number(item.overtime_hours));
        document.querySelector('#payslip-gross').textContent = moneyFormat.format(Number(item.gross_pay));
        document.querySelector('#payslip-deduction-lines').innerHTML = response.deductions.map((deduction) =>
          `<div class="payslip-line-item payslip-deduction"><span>${escapeHtml(deduction.name)}</span><strong>${moneyFormat.format(Number(deduction.amount))}</strong></div>`
        ).join('');
        document.querySelector('#payslip-total-deductions').textContent = moneyFormat.format(Number(item.total_deductions));
        document.querySelector('#payslip-net').textContent = moneyFormat.format(Number(item.net_pay));
        dialog.showModal();
      } catch (error) {
        showToast(error.message);
      }
    };
    const downloadBlob = async (url, filename) => {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'The download could not be completed.');
      }
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    };

    const tabs = [...document.querySelectorAll('[data-payroll-record-tab]')];
    const setActiveTab = (name) => {
      tabs.forEach((tab) => {
        const isSelected = tab.dataset.payrollRecordTab === name;
        tab.setAttribute('aria-selected', String(isSelected));
        tab.tabIndex = isSelected ? 0 : -1;
        document.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !isSelected;
      });
    };
    tabs.forEach((tab) => tab.addEventListener('click', () => setActiveTab(tab.dataset.payrollRecordTab)));
    runSelect.addEventListener('change', renderRun);
    document.querySelector('#payslip-search').addEventListener('input', renderPayslips);
    document.querySelector('[data-clear-payslip-search]').addEventListener('click', () => {
      const search = document.querySelector('#payslip-search');
      search.value = '';
      renderPayslips();
      search.focus();
    });
    payslipBody.addEventListener('click', (event) => {
      const button = event.target.closest('[data-open-payslip]');
      if (button) openPayslip(Number(button.dataset.openPayslip));
      const payButton = event.target.closest('[data-pay-payslip]');
      if (payButton) openPayout(Number(payButton.dataset.payPayslip));
    });

    // Xendit salary payout (Payroll Clerk only)
    const payoutDialog = document.querySelector('#payout-dialog');
    const payoutFields = ['#payout-channel', '#payout-holder', '#payout-number']
      .map((selector) => document.querySelector(selector));
    const [payoutChannel, payoutHolder, payoutNumber] = payoutFields;
    const payoutSend = document.querySelector('#payout-send');
    const payoutRefresh = document.querySelector('#payout-refresh');
    let payoutItemId = null;
    let payoutAmount = 0;
    let payoutPollTimer = null;

    const openPayout = async (itemId, attempt = 0) => {
      clearTimeout(payoutPollTimer);
      try {
        const info = await window.payrollApi.apiFetch(`/api/payouts/payslips/${itemId}`);
        payoutItemId = itemId;
        payoutAmount = Number(info.amount);
        const payout = info.payout;
        const label = payout ? payoutLabel(payout.status) : null;
        const unconfirmed = Boolean(payout && !payout.xendit_id && label !== 'Failed');
        const locked = Boolean(payout && label !== 'Failed');
        const saved = (unconfirmed ? payout : info.account) || {};
        payoutChannel.innerHTML = Object.entries(info.channels)
          .map(([code, name]) => `<option value="${code}">${escapeHtml(name)}</option>`).join('');
        payoutChannel.value = saved.channel_code || 'PH_GCASH';
        payoutHolder.value = saved.account_holder_name || info.employee_name;
        payoutNumber.value = saved.account_number || '';
        payoutFields.forEach((field) => { field.disabled = locked; });
        document.querySelector('#payout-summary').textContent =
          `${info.employee_name} · ${moneyFormat.format(payoutAmount)}`;
        const modeNote = {
          demo: 'DEMO MODE: simulation only. Xendit is not contacted and no money is sent.',
          test: 'TEST MODE: no real money is sent.',
          live: 'LIVE MODE: real money will be sent.',
          off: 'Xendit is not set up on the server (XENDIT_SECRET_KEY).',
        }[info.mode];
        const hint = {
          'Processing': 'Xendit is still processing this payment. Use Check status in a moment.',
          'Paid': 'This salary has been paid.',
          'Paid (demo)': 'This salary was paid in demo mode.',
          'Failed': 'This payment failed. You can correct the details and send again.',
          'Needs checking': 'The result is unclear. Press Check status before sending again.',
        }[label] || '';
        const modeChip = { demo: 'DEMO', test: 'TEST MODE', live: 'LIVE', off: 'NOT SET UP' }[info.mode];
        const reason = payout && payout.failure_reason && label === 'Failed'
          ? `<div class="payout-notice-reason">${escapeHtml(payout.failure_reason)}</div>` : '';
        const notice = document.querySelector('#payout-notice');
        notice.className = `portal-request-disclaimer payout-notice payout-notice-${info.mode}`;
        notice.innerHTML = `<div class="payout-notice-top"><span class="payout-mode-chip">${modeChip}</span>${
          payout ? payoutBadge(payout.status) : ''}</div>
          <div class="payout-notice-text">${escapeHtml(hint || modeNote)}</div>${reason}
          ${hint ? `<div class="payout-notice-sub">${escapeHtml(modeNote)}${payout ? ` (${escapeHtml(payout.status)})` : ''}</div>` : ''}`;
        payoutSend.disabled = info.mode === 'off' || (locked && !unconfirmed);
        payoutSend.textContent = unconfirmed ? 'Retry payment' : 'Send payment';
        payoutRefresh.disabled = info.mode === 'off' || info.mode === 'demo' || !payout;
        payoutRefresh.textContent = 'Check status';
        if (!payoutDialog.open) payoutDialog.showModal();
        // While Xendit is still processing, ask again every 5 seconds (up to 5 minutes),
        // so the status turns to Paid on its own without pressing Check status.
        if (label === 'Processing' && (info.mode === 'test' || info.mode === 'live') && attempt < 60) {
          payoutPollTimer = setTimeout(() => {
            if (payoutDialog.open && payoutItemId === itemId) openPayout(itemId, attempt + 1);
          }, 5000);
        } else if (attempt > 0) {
          reloadPayslips().catch((error) => showToast(error.message));
        }
      } catch (error) {
        showToast(error.message);
      }
    };

    const reloadPayslips = async () => {
      payslips = (await window.payrollApi.apiFetch('/api/payslips')).payslips;
      renderPayslips();
    };

    const runPayoutAction = async (url, body) => {
      payoutSend.disabled = true;
      payoutRefresh.disabled = true;
      (url.endsWith('/refresh') ? payoutRefresh : payoutSend).textContent =
        url.endsWith('/refresh') ? 'Checking…' : 'Sending…';
      try {
        const result = await window.payrollApi.apiFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body || {}),
        });
        showToast(`Payment status: ${payoutLabel(result.payout.status)}`, 'success');
      } catch (error) {
        showToast(error.message, 'error');
      }
      await openPayout(payoutItemId);
      await reloadPayslips().catch((error) => showToast(error.message));
    };

    document.querySelector('#payout-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const channelName = payoutChannel.options[payoutChannel.selectedIndex].text;
      if (!window.confirm(`Send ${moneyFormat.format(payoutAmount)} to ${payoutHolder.value} (${channelName} ${payoutNumber.value})?`)) return;
      runPayoutAction(`/api/payouts/payslips/${payoutItemId}`, {
        channel_code: payoutChannel.value,
        account_holder_name: payoutHolder.value,
        account_number: payoutNumber.value,
      });
    });
    payoutRefresh.addEventListener('click', () => runPayoutAction(`/api/payouts/payslips/${payoutItemId}/refresh`));
    document.querySelector('#payout-close').addEventListener('click', () => payoutDialog.close());
    payoutDialog.addEventListener('close', () => clearTimeout(payoutPollTimer));
    document.querySelectorAll('[data-close-payslip]').forEach((button) => button.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    document.querySelector('[data-download-payslip]').addEventListener('click', async () => {
      if (!currentPayslipId) return;
      try {
        await downloadBlob(`/api/payslips/${currentPayslipId}/pdf`, `payslip-${currentPayslipId}.pdf`);
      } catch (error) {
        showToast(error.message);
      }
    });
    document.querySelector('#register-export-button').addEventListener('click', async () => {
      const run = selectedRun();
      if (!run) return;
      try {
        await downloadBlob(`/api/reports/payroll-register?run_id=${run.id}`, `payroll-register-${run.id}.csv`);
      } catch (error) {
        showToast(error.message);
      }
    });

    loadRuns();
  }

  function initializeReportsWorkspace() {
    const reportBody = document.querySelector('#report-table-body');
    const auditBody = document.querySelector('#audit-log-body');
    const pipelineList = document.querySelector('#pipeline-stages');
    if (!reportBody || !auditBody || !pipelineList) return;

    const reportType = document.querySelector('#report-type-filter');
    const reportPeriod = document.querySelector('#report-period-filter');
    const reportSearch = document.querySelector('#report-search');
    const auditSearch = document.querySelector('#audit-search');
    const auditCategory = document.querySelector('#audit-category-filter');
    const moneyFormat = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
    const hoursFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
    const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;
    let runs = [];
    let auditEntries = [];
    let pipelineRuns = [];
    let filteredRows = [];
    let filteredAudit = [];

    const reportRows = () => {
      const approved = runs.filter((run) => reportPeriod.value === 'all' || String(run.id) === reportPeriod.value);
      if (reportType.value === 'earnings') {
        return approved.flatMap((run) => run.items.map((item) => ({
          values: [run.period_name, item.employee_number, item.full_name,
            hoursFormat.format(Number(item.regular_hours)), hoursFormat.format(Number(item.overtime_hours)),
            moneyFormat.format(Number(item.hourly_rate)), moneyFormat.format(Number(item.gross_pay)),
            moneyFormat.format(Number(item.total_deductions)), moneyFormat.format(Number(item.net_pay))],
        })));
      }
      if (reportType.value === 'deductions') {
        return approved.map((run) => ({
          values: [run.period_name, run.run_number, String(run.items.length),
            moneyFormat.format(Number(run.total_deductions))],
        }));
      }
      return approved.map((run) => ({
        values: [run.period_name, run.run_number, String(run.items.length),
          moneyFormat.format(Number(run.total_gross)), moneyFormat.format(Number(run.total_deductions)),
          moneyFormat.format(Number(run.total_net))],
      }));
    };
    const headings = () => reportType.value === 'earnings'
      ? ['PAY PERIOD', 'EMPLOYEE ID', 'EMPLOYEE', 'REGULAR HOURS', 'OVERTIME HOURS', 'HOURLY RATE', 'GROSS PAY', 'DEDUCTIONS', 'NET PAY']
      : reportType.value === 'deductions'
        ? ['PAY PERIOD', 'RUN', 'EMPLOYEES', 'TOTAL DEDUCTIONS']
        : ['PAY PERIOD', 'RUN', 'EMPLOYEES', 'GROSS PAY', 'DEDUCTIONS', 'NET PAY'];
    const renderReport = () => {
      const allRows = reportRows();
      const query = reportSearch.value.trim().toLocaleLowerCase();
      filteredRows = allRows.filter((row) => row.values.some((value) => value.toLocaleLowerCase().includes(query)));
      const header = headings();
      document.querySelector('#report-table-head').innerHTML = `<tr>${header.map((heading) => `<th>${heading}</th>`).join('')}</tr>`;
      reportBody.innerHTML = filteredRows.map((row) => `<tr>${row.values.map((value) => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('');
      document.querySelector('#report-empty-state').hidden = filteredRows.length > 0;
      document.querySelector('#report-row-count').textContent = String(filteredRows.length);
      document.querySelector('#report-results-description').textContent = reportType.options[reportType.selectedIndex].text;
      const selectedRuns = runs.filter((run) => reportPeriod.value === 'all' || String(run.id) === reportPeriod.value);
      document.querySelector('#report-period-count').textContent = String(selectedRuns.length);
      document.querySelector('#report-employee-count').textContent = String(selectedRuns.reduce((sum, run) => sum + run.items.length, 0));
      document.querySelector('#report-gross-total').textContent = moneyFormat.format(selectedRuns.reduce((sum, run) => sum + Number(run.total_gross), 0));
      document.querySelector('#report-net-total').textContent = moneyFormat.format(selectedRuns.reduce((sum, run) => sum + Number(run.total_net), 0));
      document.querySelector('#report-deduction-note').textContent = `Total deductions: ${moneyFormat.format(selectedRuns.reduce((sum, run) => sum + Number(run.total_deductions), 0))}`;
      document.querySelector('#payroll-report-chart').innerHTML = selectedRuns.length
        ? selectedRuns.map((run) => `<p>${escapeHtml(run.period_name)} ? Gross ${moneyFormat.format(Number(run.total_gross))} ? Net ${moneyFormat.format(Number(run.total_net))}</p>`).join('')
        : '<p>No approved payroll runs are available.</p>';
    };
    const categoryFor = (action) => {
      if (action.includes('approve') || action.includes('reject') || action.includes('reverse')) return 'Approval';
      if (action.includes('payslip')) return 'Payslips';
      if (action.includes('csv') || action.includes('pipeline')) return 'Pipeline';
      if (action.includes('register') || action.includes('report')) return 'Reports';
      return 'Payroll';
    };
    const renderAudit = () => {
      const query = auditSearch.value.trim().toLocaleLowerCase();
      const category = auditCategory.value;
      filteredAudit = auditEntries.filter((entry) => {
        const entryCategory = categoryFor(entry.action);
        const values = [entry.action, entry.actor_email, entry.entity_type, entry.details, entry.created_at].join(' ').toLocaleLowerCase();
        return (!category || entryCategory === category) && (!query || values.includes(query));
      });
      auditBody.innerHTML = filteredAudit.map((entry) => `<tr>
        <td>${entry.id}</td><td>${escapeHtml(entry.created_at)}</td><td>${escapeHtml(categoryFor(entry.action))}</td>
        <td>${escapeHtml(entry.actor_email || 'System')}</td><td>${escapeHtml(entry.action)}</td>
        <td>${escapeHtml(`${entry.entity_type || ''} ${entry.entity_id || ''}`)}</td><td>Recorded</td>
      </tr>`).join('');
      document.querySelector('#audit-empty-state').hidden = filteredAudit.length > 0;
      document.querySelector('#audit-visible-count').textContent = String(filteredAudit.length);
      document.querySelector('#audit-total-count').textContent = String(auditEntries.length);
    };
    const loadPipelineRun = async () => {
      const runId = document.querySelector('#pipeline-run-select').value;
      const run = pipelineRuns.find((item) => String(item.id) === runId);
      if (!run) {
        pipelineList.innerHTML = '<li>No pipeline stages have been recorded.</li>';
        document.querySelector('#pipeline-run-id').textContent = '?';
        document.querySelector('#pipeline-run-type').textContent = '?';
        document.querySelector('#pipeline-run-status').textContent = '?';
        document.querySelector('#pipeline-records').textContent = '0';
        document.querySelector('#pipeline-feedback').textContent = 'No pipeline run is selected.';
        return;
      }
      try {
        const data = await window.payrollApi.apiFetch(`/api/pipeline/runs/${run.id}`);
        document.querySelector('#pipeline-run-id').textContent = String(run.id);
        document.querySelector('#pipeline-run-type').textContent = run.pipeline_type;
        document.querySelector('#pipeline-run-status').textContent = run.status;
        document.querySelector('#pipeline-records').textContent = String(run.records_processed);
        document.querySelector('#pipeline-feedback').textContent = `${run.error_count} row error${run.error_count === 1 ? '' : 's'} recorded.`;
        document.querySelector('#pipeline-ready-badge').textContent = run.status;
        pipelineList.innerHTML = data.stages.map((stage) => `<li><strong>${escapeHtml(stage.stage_name)}</strong><span>${escapeHtml(stage.status)} · ${stage.records_processed} processed · ${stage.error_count} errors</span></li>`).join('')
          || '<li>No pipeline stages have been recorded.</li>';
      } catch (error) {
        showToast(error.message);
      }
    };
    const downloadCsv = (filename, columns, rows) => {
      const csv = `\uFEFF${[columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const tabs = [...document.querySelectorAll('[data-report-tab]')];
    const setActiveTab = (name) => {
      tabs.forEach((tab) => {
        const active = tab.dataset.reportTab === name;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        document.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !active;
      });
    };
    tabs.forEach((tab) => tab.addEventListener('click', () => setActiveTab(tab.dataset.reportTab)));
    [reportType, reportPeriod, reportSearch].forEach((control) => {
      control.addEventListener('input', renderReport);
      control.addEventListener('change', renderReport);
    });
    [auditSearch, auditCategory].forEach((control) => {
      control.addEventListener('input', renderAudit);
      control.addEventListener('change', renderAudit);
    });
    document.querySelectorAll('[data-clear-audit-filters]').forEach((button) => button.addEventListener('click', () => {
      auditSearch.value = '';
      auditCategory.value = '';
      renderAudit();
    }));
    document.querySelector('#report-export-button').addEventListener('click', () => downloadCsv('payroll-report.csv', headings(), filteredRows.map((row) => row.values)));
    document.querySelector('#audit-export-button').addEventListener('click', () => downloadCsv(
      'payroll-audit-log.csv', ['ID', 'Date', 'Category', 'Actor', 'Action', 'Entity', 'Details'],
      filteredAudit.map((entry) => [entry.id, entry.created_at, categoryFor(entry.action), entry.actor_email || 'System', entry.action, `${entry.entity_type || ''} ${entry.entity_id || ''}`, entry.details || '']),
    ));
    document.querySelector('#pipeline-run-select').addEventListener('change', loadPipelineRun);

    Promise.all([
      window.payrollApi.apiFetch('/api/payroll-runs'),
      window.payrollApi.apiFetch('/api/pipeline/runs'),
    ]).then(async ([runData, pipelineData]) => {
      const approved = runData.payroll_runs.filter((run) => run.status === 'Approved');
      runs = await Promise.all(approved.map(async (run) => {
        const detail = await window.payrollApi.apiFetch(`/api/payroll-runs/${run.id}`);
        return detail.payroll_run;
      }));
      reportPeriod.innerHTML = '<option value="all">All periods</option>' + runs.map((run) =>
        `<option value="${run.id}">${escapeHtml(run.period_name)}</option>`
      ).join('');
      pipelineRuns = pipelineData.pipeline_runs;
      const pipelineSelect = document.querySelector('#pipeline-run-select');
      pipelineSelect.innerHTML = pipelineRuns.length
        ? pipelineRuns.map((run) => `<option value="${run.id}">#${run.id} · ${escapeHtml(run.pipeline_type)}</option>`).join('')
        : '<option value="">No pipeline runs</option>';
      const auditData = await window.payrollApi.apiFetch('/api/reports/audit-logs');
      auditEntries = auditData.audit_logs;
      renderAudit();
      renderReport();
      await loadPipelineRun();
    }).catch((error) => {
      showToast(error.message);
      reportBody.innerHTML = '<tr><td>Report data could not be loaded.</td></tr>';
    });
  }

  function payoutLabel(status) {
    if (!status) return 'Not yet paid';
    if (status === 'SUCCEEDED') return 'Paid';
    if (status === 'DEMO_SUCCEEDED') return 'Paid (demo)';
    if (['FAILED', 'CANCELLED', 'REVERSED', 'REJECTED', 'COMPLIANCE_REJECTED'].includes(status)) return 'Failed';
    if (status === 'UNKNOWN') return 'Needs checking';
    return 'Processing';
  }

  function payoutBadge(status) {
    const label = payoutLabel(status);
    const tone = {
      'Paid': 'paid', 'Paid (demo)': 'paid', 'Failed': 'failed',
      'Needs checking': 'warn', 'Processing': 'processing', 'Not yet paid': 'none',
    }[label] || 'none';
    return `<span class="pay-badge pay-badge-${tone}"><span></span>${label}</span>`;
  }

  function showToast(message, type = 'info') {
    const region = document.querySelector('#toast-region');
    if (!region) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    region.append(toast);
    window.setTimeout(() => toast.remove(), 3500);
  }

  function initializePasswordChange() {
    const menus = document.querySelectorAll('.profile-menu');
    if (!menus.length) return;

    menus.forEach((menu) => {
      if (menu.querySelector('[data-change-password]')) return;
      const control = document.createElement('button');
      control.className = 'profile-menu-action';
      control.type = 'button';
      control.dataset.changePassword = '';
      control.textContent = 'Change password';
      menu.insertBefore(control, menu.querySelector('[data-logout]'));
    });

    const dialog = document.createElement('dialog');
    dialog.className = 'employee-dialog change-password-dialog';
    dialog.setAttribute('aria-labelledby', 'change-password-title');
    dialog.innerHTML = `
      <form class="employee-dialog-form" data-change-password-form>
        <div class="dialog-heading">
          <div>
            <span class="eyebrow">ACCOUNT SECURITY</span>
            <h2 id="change-password-title">Change password</h2>
            <p>Enter your current password, then choose a new password with 12 to 128 characters.</p>
          </div>
          <button class="dialog-close" type="button" aria-label="Close" data-close-password-dialog>&times;</button>
        </div>
        <div class="employee-form-grid">
          <label class="form-field form-field-wide">Current password
            <input name="current_password" type="password" autocomplete="current-password" required>
          </label>
          <label class="form-field form-field-wide">New password
            <input name="new_password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required>
          </label>
          <label class="form-field form-field-wide">Confirm new password
            <input name="confirm_password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required>
          </label>
        </div>
        <p class="form-error" role="alert" data-password-error hidden></p>
        <div class="dialog-actions">
          <button class="button" type="button" data-cancel-password>Cancel</button>
          <button class="button button-primary" type="submit">Save password</button>
        </div>
      </form>`;
    document.body.append(dialog);

    const form = dialog.querySelector('[data-change-password-form]');
    const errorMessage = dialog.querySelector('[data-password-error]');
    const submitButton = form.querySelector('[type="submit"]');

    document.querySelectorAll('[data-change-password]').forEach((control) => {
      control.addEventListener('click', () => {
        closeDropdowns();
        form.reset();
        errorMessage.textContent = '';
        errorMessage.hidden = true;
        dialog.showModal();
        form.elements.current_password.focus();
      });
    });

    dialog.querySelector('[data-close-password-dialog]').addEventListener('click', () => dialog.close());
    dialog.querySelector('[data-cancel-password]').addEventListener('click', () => dialog.close());
    form.addEventListener('input', () => {
      errorMessage.textContent = '';
      errorMessage.hidden = true;
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;

      errorMessage.textContent = '';
      errorMessage.hidden = true;
      submitButton.disabled = true;
      try {
        const result = await apiFetch('/api/account/password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.fromEntries(new FormData(form))),
        });
        form.reset();
        dialog.close();
        showToast(result.message);
      } catch (error) {
        errorMessage.textContent = error.message;
        errorMessage.hidden = false;
      } finally {
        submitButton.disabled = false;
      }
    });
  }

  function initializeEmployeePortal() {
    const portalPage = document.querySelector('[data-portal-page]');
    const payslipDialog = document.querySelector('#payslip-dialog');
    if (!portalPage || !payslipDialog) return;
    // Each sidebar link is its own page, so any of these may be missing.
    const periodSelect = document.querySelector('#portal-period-select');
    const recordsBody = document.querySelector('#portal-records-body');
    const payslipsBody = document.querySelector('#portal-payslips-body');
    const setText = (selector, value) => {
      const element = document.querySelector(selector);
      if (element) element.textContent = value;
    };
    const selectedPayslip = () => payslips.find((slip) => String(slip.id) === periodSelect?.value);

    const moneyFormat = new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const hoursFormat = new Intl.NumberFormat('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);
    const formatDate = (value) => new Intl.DateTimeFormat('en-PH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(`${value}T00:00:00`));
    const displayPeriod = (slip) => `${formatDate(slip.start_date)} – ${formatDate(slip.end_date)}`;
    let timeRecords = [];
    let payslips = [];
    let activePayslipId = null;
    const getActiveSection = () => ({
      '/portal/index.html': 'overview',
      '/portal/time-records.html': 'time-records',
      '/portal/payslips.html': 'payslips',
      '/portal/profile.html': 'profile',
    })[window.location.pathname] || 'overview';
    const setActiveSection = (name) => {
      document.querySelectorAll('[data-portal-nav]').forEach((link) => {
        const selected = link.dataset.portalNav === name;
        link.classList.toggle('active', selected);
        if (selected) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
      document.querySelectorAll('[data-portal-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.portalPanel !== name;
      });
    };

    const renderRecords = () => {
      const selectedSlip = selectedPayslip();
      const filtered = selectedSlip
        ? timeRecords.filter((record) => record.work_date >= selectedSlip.start_date
          && record.work_date <= selectedSlip.end_date)
        : timeRecords;
      const totalHours = filtered.reduce((total, record) => (
        total + Number(record.regular_hours || 0) + Number(record.overtime_hours || 0)
      ), 0);
      const rows = filtered.map((record) => {
        const hours = Number(record.regular_hours || 0) + Number(record.overtime_hours || 0);
        return `<tr>
          <td>${escapeHtml(formatDate(record.work_date))}</td>
          <td>${escapeHtml(record.time_in)}</td>
          <td>${escapeHtml(record.time_out)}</td>
          <td>${escapeHtml(record.break_minutes)} min</td>
          <td class="portal-numeric">${hoursFormat.format(hours)}</td>
        </tr>`;
      }).join('');
      const emptyRow = '<tr><td colspan="5">No time records for this period.</td></tr>';
      if (recordsBody) recordsBody.innerHTML = rows || emptyRow;
      const overviewBody = document.querySelector('#portal-overview-records');
      if (overviewBody) overviewBody.innerHTML = filtered.slice(0, 3).map((record) => {
        const hours = Number(record.regular_hours || 0) + Number(record.overtime_hours || 0);
        return `<tr><td>${escapeHtml(formatDate(record.work_date))}</td>
          <td class="portal-numeric">${hoursFormat.format(hours)}</td>
          <td><span class="portal-record-status">${escapeHtml(record.status)}</span></td></tr>`;
      }).join('') || '<tr><td colspan="3">No time records for this period.</td></tr>';
      setText('#portal-record-count', String(filtered.length));
      setText('#portal-record-count-copy', String(filtered.length));
      setText('#portal-record-count-footer', String(filtered.length));
      setText('#portal-hours-total', hoursFormat.format(totalHours));
      setText('#portal-current-period', selectedSlip
        ? displayPeriod(selectedSlip) : 'All recorded time');
      setText('#portal-record-period', selectedSlip
        ? `Showing ${displayPeriod(selectedSlip)}` : 'All recorded time');
    };

    const renderPayslips = () => {
      if (!payslipsBody) return;
      payslipsBody.innerHTML = payslips.map((slip) => `<tr>
        <td><span class="payroll-person-copy"><strong>${escapeHtml(slip.period_name)}</strong>
          <small>${escapeHtml(displayPeriod(slip))}</small></span></td>
        <td class="portal-numeric">${hoursFormat.format(Number(slip.regular_hours) + Number(slip.overtime_hours))}</td>
        <td class="portal-numeric">${moneyFormat.format(Number(slip.gross_pay))}</td>
        <td class="portal-numeric portal-pay-emphasis">${moneyFormat.format(Number(slip.net_pay))}</td>
        <td><span class="portal-record-status">${escapeHtml(slip.status)}</span></td>
        <td><span class="portal-record-status">${payoutLabel(slip.payout_status)}</span></td>
        <td><button class="button button-outline button-small" type="button" data-open-payslip-id="${slip.id}">View statement</button></td>
      </tr>`).join('') || '<tr><td colspan="7">No approved payslips are available.</td></tr>';
      setText('#portal-payslip-count', String(payslips.length));
      setText('#portal-payslip-period', payslips.length
        ? 'Approved payroll statements' : 'No approved payroll statements are available.');
    };

    const renderSelectedPayslip = () => {
      const slip = selectedPayslip();
      setText('#portal-gross-total', moneyFormat.format(Number(slip?.gross_pay || 0)));
      setText('#portal-deductions-total', moneyFormat.format(Number(slip?.total_deductions || 0)));
      setText('#portal-net-total', moneyFormat.format(Number(slip?.net_pay || 0)));
      setText('#portal-latest-run', slip?.run_number || '—');
      setText('#portal-latest-period', slip ? displayPeriod(slip) : 'No approved payslip available');
      setText('#portal-latest-net', moneyFormat.format(Number(slip?.net_pay || 0)));
      const latestButton = document.querySelector('[data-open-latest-payslip]');
      if (latestButton) latestButton.disabled = !slip;
      renderRecords();
    };

    const openPayslip = async (itemId) => {
      try {
        const result = await apiFetch(`/api/payslips/${itemId}`);
        const slip = result.payslip;
        activePayslipId = slip.id;
        document.querySelector('#payslip-dialog-title').textContent = slip.period_name;
        document.querySelector('#payslip-period-label').textContent = `${slip.start_date} – ${slip.end_date}`;
        document.querySelector('#payslip-run-reference').textContent = slip.run_number;
        document.querySelector('#payslip-employee-name').textContent = slip.full_name;
        document.querySelector('#payslip-employee-number').textContent = slip.employee_number;
        document.querySelector('#payslip-hourly-rate').textContent = moneyFormat.format(Number(slip.hourly_rate));
        document.querySelector('#payslip-hours').textContent = hoursFormat.format(Number(slip.regular_hours));
        document.querySelector('#payslip-overtime-hours').textContent = hoursFormat.format(Number(slip.overtime_hours));
        document.querySelector('#payslip-gross').textContent = moneyFormat.format(Number(slip.gross_pay));
        document.querySelector('#payslip-total-deductions').textContent = moneyFormat.format(Number(slip.total_deductions));
        document.querySelector('#payslip-net').textContent = moneyFormat.format(Number(slip.net_pay));
        document.querySelector('#payslip-deduction-lines').innerHTML = result.deductions.map((deduction) => `
          <div class="payslip-line-item payslip-deduction">
            <span>${escapeHtml(deduction.name)}</span><strong>${moneyFormat.format(Number(deduction.amount))}</strong>
          </div>`).join('') || '<div class="payslip-line-item"><span>No deductions</span><strong>₱0.00</strong></div>';
        payslipDialog.showModal();
      } catch (error) {
        showToast(error.message);
      }
    };

    periodSelect?.addEventListener('change', () => {
      try { sessionStorage.setItem('portal-period', periodSelect.value); } catch { /* optional */ }
      renderSelectedPayslip();
    });
    payslipsBody?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-open-payslip-id]');
      if (button) openPayslip(button.dataset.openPayslipId);
    });
    document.querySelector('[data-open-latest-payslip]')?.addEventListener('click', () => {
      if (periodSelect?.value) openPayslip(periodSelect.value);
    });
    document.querySelectorAll('[data-close-portal-payslip]').forEach((button) => {
      button.addEventListener('click', () => payslipDialog.close());
    });
    payslipDialog.addEventListener('click', (event) => {
      if (event.target === payslipDialog) payslipDialog.close();
    });
    document.querySelector('[data-download-portal-payslip]').addEventListener('click', () => {
      if (activePayslipId) window.location.assign(`/api/payslips/${activePayslipId}/pdf`);
    });

    setActiveSection(getActiveSection());
    Promise.all([
      apiFetch('/api/me'),
      apiFetch('/api/time-records'),
      apiFetch('/api/payslips'),
    ]).then(([account, records, statements]) => {
      const employee = account.employee;
      if (employee) {
        setText('#portal-employee-name', employee.full_name);
        setText('#portal-employee-number', employee.employee_number);
        setText('#portal-employee-email', employee.email);
        setText('#portal-employee-department', employee.department);
        setText('#portal-employee-position', employee.position);
        setText('#portal-employee-rate', moneyFormat.format(Number(employee.hourly_rate)));
        setText('#portal-profile-status', employee.status);
        setText('#portal-profile-avatar', employee.full_name
          .split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase());
      }
      timeRecords = records.time_records || [];
      payslips = statements.payslips || [];
      if (periodSelect) {
        periodSelect.innerHTML = payslips.map((slip) =>
          `<option value="${slip.id}">${escapeHtml(slip.period_name)} · ${escapeHtml(displayPeriod(slip))}</option>`
        ).join('') || '<option value="">No approved payslips available</option>';
        let remembered = null;
        try { remembered = sessionStorage.getItem('portal-period'); } catch { /* optional */ }
        const chosen = payslips.find((slip) => String(slip.id) === remembered) || payslips[0];
        if (chosen) periodSelect.value = String(chosen.id);
      }
      renderPayslips();
      renderSelectedPayslip();
    }).catch((error) => {
      showToast(error.message);
      if (recordsBody) recordsBody.innerHTML = '<tr><td colspan="5">Unable to load your time records.</td></tr>';
      if (payslipsBody) payslipsBody.innerHTML = '<tr><td colspan="7">Unable to load your payslips.</td></tr>';
    });
  }
})();