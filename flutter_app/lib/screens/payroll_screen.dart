import 'package:flutter/material.dart';
import '../services/api.dart';

class PayrollScreen extends StatefulWidget {
  const PayrollScreen({super.key});

  @override
  State<PayrollScreen> createState() => _PayrollScreenState();
}

class _PayrollScreenState extends State<PayrollScreen> {
  bool _loading = true;
  String _fyLabel = '';
  List<Map<String, dynamic>> _entries = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await TaskMsApi.action('payroll_overview');
      final list = ((res['payroll_entries'] as List?) ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
      if (mounted) {
        setState(() {
          _fyLabel = (res['active_fy']?['label'] ?? '').toString();
          _entries = list;
        });
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = TaskMsApi.role == 'admin';
    return Scaffold(
      appBar: AppBar(
        title: Text(
          isAdmin ? 'Payroll & Rent' : 'My Payslips',
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(14),
                children: [
                  if (_fyLabel.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Chip(label: Text('Fiscal Year $_fyLabel (Shrawan–Ashadh)')),
                    ),
                  if (_entries.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(32),
                      child: Center(child: Text('No payroll entries generated yet.')),
                    )
                  else
                    ..._entries.map(
                      (p) => Card(
                        margin: const EdgeInsets.only(bottom: 8),
                        child: ListTile(
                          leading: const Icon(Icons.receipt_long, color: Color(0xFF059669)),
                          title: Text('${p['month_name'] ?? ''} · NPR ${p['net_payable'] ?? 0}',
                              style: const TextStyle(fontWeight: FontWeight.w700)),
                          subtitle: Text(
                              '${p['present_days'] ?? 0}P · ${p['approved_leave_days'] ?? 0}L · ${p['absent_days'] ?? 0}A'),
                          trailing: Chip(label: Text((p['status'] ?? 'Pending').toString())),
                        ),
                      ),
                    ),
                ],
              ),
            ),
    );
  }
}
