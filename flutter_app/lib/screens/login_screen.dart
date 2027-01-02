import 'package:flutter/material.dart';
import '../services/api.dart';

enum _AuthStep { phone, pin, otp, setupPin, email }

class LoginScreen extends StatefulWidget {
  final VoidCallback onLoggedIn;
  const LoginScreen({super.key, required this.onLoggedIn});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  _AuthStep _step = _AuthStep.phone;
  bool _busy = false;
  String? _error;
  String _roleHint = '';
  String _nameHint = '';

  final _phoneCtrl = TextEditingController(text: TaskMsApi.lastPhone);
  final _pinCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();
  final _newPinCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _pinCtrl.dispose();
    _otpCtrl.dispose();
    _newPinCtrl.dispose();
    _emailCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _checkPhone() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await TaskMsApi.checkPhone(_phoneCtrl.text);
      if (r['exists'] != true) {
        throw Exception('No account found for this phone number.');
      }
      final isSA = r['is_super_admin'] == true;
      final role = isSA ? 'Super Admin' : (r['role'] ?? 'staff').toString().toUpperCase();
      _roleHint = role;
      _nameHint = (r['full_name_hint'] ?? '').toString();
      if (r['has_pin'] == true) {
        setState(() => _step = _AuthStep.pin);
      } else {
        await TaskMsApi.requestPhoneOtp(_phoneCtrl.text);
        setState(() => _step = _AuthStep.otp);
      }
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendOtp() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await TaskMsApi.requestPhoneOtp(_phoneCtrl.text);
      setState(() => _step = _AuthStep.otp);
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyOtp() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final data = await TaskMsApi.verifyPhoneOtp(_phoneCtrl.text, _otpCtrl.text);
      if (data['needs_pin_setup'] == true) {
        setState(() => _step = _AuthStep.setupPin);
      } else {
        widget.onLoggedIn();
      }
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pinLogin() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await TaskMsApi.loginWithAppPin(_phoneCtrl.text, _pinCtrl.text);
      widget.onLoggedIn();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveNewPin() async {
    final pin = _newPinCtrl.text.replaceAll(RegExp(r'\D'), '');
    if (pin.length != 6) {
      setState(() => _error = 'Please enter a 6-digit PIN');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await TaskMsApi.setAppPin(pin);
      widget.onLoggedIn();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _emailLogin() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await TaskMsApi.login(_emailCtrl.text, _passCtrl.text);
      widget.onLoggedIn();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF0F172A), Color(0xFF142B4C), Color(0xFF1E3A8A)],
          ),
        ),
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Card(
                  color: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Container(
                          width: 58,
                          height: 58,
                          decoration: BoxDecoration(
                            gradient: const LinearGradient(
                              colors: [Color(0xFF2563EB), Color(0xFF142B4C)],
                            ),
                            borderRadius: BorderRadius.circular(18),
                          ),
                          alignment: Alignment.center,
                          child: const Text(
                            'GE',
                            style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 22),
                          ),
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Global Era TaskMS',
                          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          'Super Admin · Admin · Manager · User',
                          style: TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
                        ),
                        if (_roleHint.isNotEmpty && _step != _AuthStep.phone && _step != _AuthStep.email) ...[
                          const SizedBox(height: 10),
                          Chip(
                            label: Text(
                              '${_nameHint.isNotEmpty ? "$_nameHint · " : ""}$_roleHint',
                              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12),
                            ),
                          ),
                        ],
                        const SizedBox(height: 20),

                        if (_step == _AuthStep.phone) ...[
                          TextField(
                            controller: _phoneCtrl,
                            keyboardType: TextInputType.phone,
                            onSubmitted: (_) => _checkPhone(),
                            decoration: const InputDecoration(
                              labelText: 'Mobile Number (10 digits)',
                              hintText: '98XXXXXXXX',
                              prefixIcon: Icon(Icons.phone_android),
                            ),
                          ),
                          const SizedBox(height: 16),
                          _primaryBtn('Continue', _checkPhone),
                          TextButton(
                            onPressed: () => setState(() { _step = _AuthStep.email; _error = null; }),
                            child: const Text('Use Email & Password instead'),
                          ),
                        ] else if (_step == _AuthStep.pin) ...[
                          TextField(
                            controller: _pinCtrl,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            obscureText: true,
                            onSubmitted: (_) => _pinLogin(),
                            decoration: const InputDecoration(
                              labelText: 'Enter 6-Digit PIN',
                              prefixIcon: Icon(Icons.pin_outlined),
                              counterText: '',
                            ),
                          ),
                          const SizedBox(height: 14),
                          _primaryBtn('Sign In with PIN', _pinLogin),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              TextButton(
                                onPressed: () => setState(() { _step = _AuthStep.phone; _error = null; }),
                                child: const Text('Change Phone'),
                              ),
                              TextButton(
                                onPressed: _busy ? null : _sendOtp,
                                child: const Text('Reset via SMS OTP'),
                              ),
                            ],
                          ),
                        ] else if (_step == _AuthStep.otp) ...[
                          const Text(
                            'We sent a 6-digit OTP via Aakash SMS to your mobile.',
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 12.5, color: Color(0xFF475569)),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _otpCtrl,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            onSubmitted: (_) => _verifyOtp(),
                            decoration: const InputDecoration(
                              labelText: '6-Digit SMS OTP',
                              prefixIcon: Icon(Icons.sms_outlined),
                              counterText: '',
                            ),
                          ),
                          const SizedBox(height: 14),
                          _primaryBtn('Verify OTP', _verifyOtp),
                          TextButton(
                            onPressed: _busy ? null : _sendOtp,
                            child: const Text('Resend OTP'),
                          ),
                        ] else if (_step == _AuthStep.setupPin) ...[
                          const Text(
                            'Create your 6-digit Quick PIN for future logins.',
                            textAlign: TextAlign.center,
                            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xFF0F172A)),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _newPinCtrl,
                            keyboardType: TextInputType.number,
                            maxLength: 6,
                            obscureText: true,
                            onSubmitted: (_) => _saveNewPin(),
                            decoration: const InputDecoration(
                              labelText: 'New 6-Digit PIN',
                              prefixIcon: Icon(Icons.lock_outline),
                              counterText: '',
                            ),
                          ),
                          const SizedBox(height: 14),
                          _primaryBtn('Save PIN & Continue', _saveNewPin),
                        ] else if (_step == _AuthStep.email) ...[
                          TextField(
                            controller: _emailCtrl,
                            keyboardType: TextInputType.emailAddress,
                            decoration: const InputDecoration(
                              labelText: 'Email Address',
                              prefixIcon: Icon(Icons.email_outlined),
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _passCtrl,
                            obscureText: true,
                            onSubmitted: (_) => _emailLogin(),
                            decoration: const InputDecoration(
                              labelText: 'Password',
                              prefixIcon: Icon(Icons.lock_outline),
                            ),
                          ),
                          const SizedBox(height: 14),
                          _primaryBtn('Sign In', _emailLogin),
                          TextButton(
                            onPressed: () => setState(() { _step = _AuthStep.phone; _error = null; }),
                            child: const Text('← Back to Phone Login'),
                          ),
                        ],

                        if (_error != null) ...[
                          const SizedBox(height: 10),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFF1F2),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: const Color(0xFFFECDD3)),
                            ),
                            child: Text(_error!, style: const TextStyle(color: Color(0xFFBE123C), fontSize: 12.5)),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _primaryBtn(String label, VoidCallback onTap) => SizedBox(
        width: double.infinity,
        height: 48,
        child: FilledButton(
          onPressed: _busy ? null : onTap,
          style: FilledButton.styleFrom(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
          child: _busy
              ? const SizedBox(
                  width: 20,
                  height: 20,
                  child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                )
              : Text(label, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
        ),
      );
}
